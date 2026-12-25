import { HalfFloatType, Vector2, RenderTarget, RendererUtils, QuadMesh, NodeMaterial, Node, NodeUpdateType, Matrix4 } from 'three/webgpu';
import { float, Fn, max, texture, uniform, uv, convertToTexture, passTexture, velocity, ivec2, mix, context, OnBeforeRenderPipeline, OnAfterRenderPipeline, safeHalfFloat } from 'three/tsl';
import { clipAABB, flickerReduction, sampleCurrentDepth } from '../utils/TAAUtils.js';
import { haltonSequence } from '../../math/Halton.js';
import { Reprojection } from '../../utils/Reprojection.js';
const _quadMesh = /*@__PURE__*/ new QuadMesh();
const _size = /*@__PURE__*/ new Vector2();
const _jitterMatrix = /*@__PURE__*/ new Matrix4();
let _rendererState;
class TRAANode extends Node {
	static get type() {
		return 'TRAANode';
	}
	constructor( beautyNode, depthNode, velocityNode, camera ) {
		super( 'vec4' );
		this.isTRAANode = true;
		this.updateBeforeType = NodeUpdateType.FRAME;
		this.beautyNode = beautyNode;
		this.depthNode = depthNode;
		this.velocityNode = velocityNode;
		this.camera = camera;
		this.depthThreshold = 0.0005;
		this.edgeDepthDiff = 0.001;
		this.maxVelocityLength = 128;
		this.useSubpixelCorrection = true;
		this._jitterIndex = 0;
		this._invSize = uniform( new Vector2() );
		this._historyRenderTarget = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
		this._historyRenderTarget.texture.name = 'TRAA / History';
		this._resolveRenderTarget = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
		this._resolveRenderTarget.texture.name = 'TRAA / Resolve';
		this._resolveMaterial = new NodeMaterial();
		this._resolveMaterial.name = 'TRAA / Resolve';
		this._textureNode = passTexture( this, this._resolveRenderTarget.texture );
		this._originalProjectionMatrix = new Matrix4();
		this._viewOffsetEnabled = false;
		this._cameraNearFar = uniform( new Vector2() );
		this._historyTextureNode = texture( this._historyRenderTarget.texture );
		this._reprojection = new Reprojection( depthNode, velocityNode, camera );
		this._reprojection.previousDepthNode.value.name = 'TRAA / Previous Depth';
		this._velocityNode = null;
	}
	getTextureNode() {
		return this._textureNode;
	}
	setSize( width, height ) {
		this._historyRenderTarget.setSize( width, height );
		this._resolveRenderTarget.setSize( width, height );
		this._invSize.value.set( 1 / width, 1 / height );
	}
	setViewOffset( width, height ) {
		// save original/unjittered projection matrix for velocity pass
		this._originalProjectionMatrix.copy( this.camera.projectionMatrix );
		this._viewOffsetEnabled = true;
		this._velocityNode.setProjectionMatrix( this._originalProjectionMatrix );
		//
		const jitterOffset = _haltonOffsets[ this._jitterIndex ];
		this.camera.projectionMatrix.premultiply( _jitterMatrix.makeTranslation(
			- 2 * ( jitterOffset[ 0 ] - 0.5 ) / width,
			2 * ( jitterOffset[ 1 ] - 0.5 ) / height,
			0
		) );
		this.camera.projectionMatrixInverse.copy( this.camera.projectionMatrix ).invert();
	}
	clearViewOffset() {
		if ( this._viewOffsetEnabled === false ) return;
		this._viewOffsetEnabled = false;
		this.camera.projectionMatrix.copy( this._originalProjectionMatrix );
		this.camera.projectionMatrixInverse.copy( this._originalProjectionMatrix ).invert();
		this._velocityNode.setProjectionMatrix( null );
		// update jitter index
		this._jitterIndex ++;
		this._jitterIndex = this._jitterIndex % _haltonOffsets.length;
	}
	updateBefore( frame ) {
		const { renderer } = frame;
		this._cameraNearFar.value.set( this.camera.near, this.camera.far );
		// keep the TRAA in sync with the dimensions of the beauty node
		const beautyRenderTarget = ( this.beautyNode.isRTTNode ) ? this.beautyNode.renderTarget : this.beautyNode.passNode.renderTarget;
		const width = beautyRenderTarget.texture.width;
		const height = beautyRenderTarget.texture.height;
		_rendererState = RendererUtils.resetRendererState( renderer, _rendererState );
		//
		const needsRestart = this._reprojection.needsHistoryReset() ||
			this._historyRenderTarget.width !== width || this._historyRenderTarget.height !== height;
		this.setSize( width, height );
		// swap history and resolve
		const historyRenderTarget = this._historyRenderTarget;
		this._historyRenderTarget = this._resolveRenderTarget;
		this._resolveRenderTarget = historyRenderTarget;
		this._historyTextureNode.value = this._historyRenderTarget.texture;
		this._textureNode.value = this._resolveRenderTarget.texture;
		// every time when the dimensions change we need fresh history data
		if ( needsRestart === true ) {
			// make sure to reset the history with the contents of the beauty buffer otherwise subsequent frames after the
			// resize will fade from a darker color to the correct one because the history was cleared with black.
			renderer.copyTextureToTexture( beautyRenderTarget.texture, this._historyRenderTarget.texture );
		}
		// resolve
		renderer.setRenderTarget( this._resolveRenderTarget );
		_quadMesh.material = this._resolveMaterial;
		_quadMesh.name = 'TRAA';
		_quadMesh.render( renderer );
		renderer.setRenderTarget( null );
		// store the depth and camera matrices for the next frame
		this._reprojection.update( renderer );
		// restore
		RendererUtils.restoreRendererState( renderer, _rendererState );
	}
	setup( builder ) {
		this.depthNode.build( builder );
		this.velocityNode.build( builder );
		this.beautyNode.build( builder );
		if ( builder.renderPipeline && ! builder.context.renderPipelineState.viewOffsetOwner ) {
			builder.context.renderPipelineState.viewOffsetOwner = this;
			OnBeforeRenderPipeline( () => {
				const size = builder.renderer.getDrawingBufferSize( _size );
				this.setViewOffset( size.width, size.height );
			} );
			OnAfterRenderPipeline( () => {
				this.clearViewOffset();
			} );
		}
		if ( builder.context.velocity !== undefined ) {
			this._velocityNode = builder.context.velocity;
		} else {
			this._velocityNode = velocity;
		}
		// Performs variance clipping.
		// See: https://developer.download.nvidia.com/gameworks/events/GDC2016/msalvi_temporal_supersampling.pdf
		const varianceClipping = Fn( ( [ positionTexel, currentColor, historyColor, gamma ] ) => {
			const offsets = [
				[ - 1, - 1 ],
				[ - 1, 1 ],
				[ 1, - 1 ],
				[ 1, 1 ],
				[ 1, 0 ],
				[ 0, - 1 ],
				[ 0, 1 ],
				[ - 1, 0 ]
			];
			const moment1 = currentColor.toVar();
			const moment2 = currentColor.pow2().toVar();
			const maxTexel = ivec2( this.beautyNode.size() ).sub( 1 ).toConst();
			for ( const [ x, y ] of offsets ) {
				// Use safeHalfFloat() to prevent NaN, negative and infinite values from propagating.
				// The load is clamped since it can read outside the image at the viewport edges.
				const neighborTexel = ivec2( positionTexel ).add( ivec2( x, y ) ).clamp( ivec2( 0 ), maxTexel );
				const neighbor = safeHalfFloat( this.beautyNode.load( neighborTexel ) );
				moment1.addAssign( neighbor );
				moment2.addAssign( neighbor.pow2() );
			}
			const N = float( offsets.length + 1 );
			const mean = moment1.div( N );
			const variance = moment2.div( N ).sub( mean.pow2() ).max( 0 ).sqrt().mul( gamma );
			const minColor = mean.sub( variance );
			const maxColor = mean.add( variance );
			return clipAABB( mean.clamp( minColor, maxColor ), historyColor, minColor, maxColor );
		} );
		// Returns the amount of subpixel (expressed within [0, 1]) in the velocity.
		const subpixelCorrection = Fn( ( [ velocityUV, textureSize ] ) => {
			const velocityTexel = velocityUV.mul( textureSize );
			const phase = velocityTexel.fract().abs();
			const weight = max( phase, phase.oneMinus() );
			return weight.x.mul( weight.y ).oneMinus().div( 0.75 );
		}, { velocityUV: 'vec2', textureSize: 'ivec2', return: 'float' } );
		const historyNode = this._historyTextureNode;
		const resolve = Fn( () => {
			const uvNode = uv();
			const textureSize = this.beautyNode.size(); // Assumes all the buffers share the same size.
			const positionTexel = uvNode.mul( textureSize );
			// sample the closest and farthest depths in the current buffer
			const currentDepth = sampleCurrentDepth( this.depthNode, positionTexel, this._cameraNearFar );
			const closestDepth = currentDepth.get( 'closestDepth' );
			const closestPositionTexel = currentDepth.get( 'closestPositionTexel' );
			const farthestDepth = currentDepth.get( 'farthestDepth' );
			// sample the previous depth
			const historyUV = this._reprojection.getHistoryUV( uvNode, closestPositionTexel ).toConst();
			const previousDepth = this._reprojection.getPreviousDepth( historyUV, this._cameraNearFar );
			// history is considered valid when the UV is in range and there's no disocclusion except on edges
			const isValidUV = historyUV.greaterThanEqual( 0 ).all().and( historyUV.lessThanEqual( 1 ).all() );
			const isEdge = farthestDepth.sub( closestDepth ).greaterThan( this.edgeDepthDiff );
			const isDisocclusion = closestDepth.sub( previousDepth ).greaterThan( this.depthThreshold );
			const hasValidHistory = isValidUV.and( isEdge.or( isDisocclusion.not() ) );
			// sample the current and previous colors, sanitized since a NaN or infinite value would never leave the history
			const currentColor = safeHalfFloat( this.beautyNode.sample( uvNode ) );
			const historyColor = safeHalfFloat( historyNode.sample( historyUV ) );
			// increase the weight towards the current frame under motion
			const motionFactor = uvNode.sub( historyUV ).mul( textureSize ).length().div( this.maxVelocityLength ).saturate();
			const currentWeight = float( 0.05 ).toVar(); // A minimum weight
			if ( this.useSubpixelCorrection ) {
				// Increase the minimum weight towards the current frame when the velocity is more subpixel.
				currentWeight.addAssign( subpixelCorrection( uvNode.sub( historyUV ), textureSize ).mul( 0.25 ) );
			}
			currentWeight.assign( hasValidHistory.select( currentWeight.add( motionFactor ).saturate(), 1 ) );
			// Perform neighborhood clipping/clamping. We use variance clipping here.
			const varianceGamma = mix( 0.5, 1, motionFactor.oneMinus().pow2() ); // Reasonable gamma range is [0.75, 2]
			const clippedHistoryColor = varianceClipping( positionTexel, currentColor, historyColor, varianceGamma );
			// flicker reduction based on luminance weighing
			const output = flickerReduction( currentColor, clippedHistoryColor, currentWeight );
			return output;
		} );
		// materials
		this._resolveMaterial.contextNode = context( builder.getSharedContext() );
		this._resolveMaterial.fragmentNode = resolve();
		return this._textureNode;
	}
	dispose() {
		super.dispose();
		this._historyRenderTarget.dispose();
		this._resolveRenderTarget.dispose();
		this._reprojection.dispose();
		this._resolveMaterial.dispose();
	}
}
export default TRAANode;
const _haltonOffsets = /*@__PURE__*/ haltonSequence( 2, 3, 32 );
export const traa = ( beautyNode, depthNode, velocityNode, camera ) => new TRAANode( convertToTexture( beautyNode ), depthNode, velocityNode, camera );
