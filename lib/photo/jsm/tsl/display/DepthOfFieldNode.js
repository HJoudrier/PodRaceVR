import { Node, NodeMaterial, NodeUpdateType, RenderTarget, Vector2, HalfFloatType, RedFormat, QuadMesh, RendererUtils } from 'three/webgpu';
import { convertToTexture, nodeObject, Fn, uniform, smoothstep, step, texture, max, uniformArray, outputStruct, vec4, vec3, vec2, uv, Loop, min, mix, context } from 'three/tsl';
import { gaussianBlur } from './GaussianBlurNode.js';
const _quadMesh = /*@__PURE__*/ new QuadMesh();
let _rendererState;
class DepthOfFieldNode extends Node {
	static get type() {
		return 'DepthOfFieldNode';
	}
	constructor( textureNode, viewZNode, focusDistanceNode, focalLengthNode, bokehScaleNode ) {
		super( 'vec4' );
		this.textureNode = textureNode;
		this.viewZNode = viewZNode;
		this.focusDistanceNode = focusDistanceNode;
		this.focalLengthNode = focalLengthNode;
		this.bokehScaleNode = bokehScaleNode;
		this._invSize = uniform( new Vector2() );
		this._CoCRT = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType, format: RedFormat, count: 2 } );
		this._CoCRT.textures[ 0 ].name = 'Depth Of Field / Near Field';
		this._CoCRT.textures[ 1 ].name = 'Depth Of Field / Far Field';
		this._CoCBlurredRT = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType, format: RedFormat } );
		this._CoCBlurredRT.texture.name = 'Depth Of Field / Near Field Blurred';
		this._blur64RT = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
		this._blur64RT.texture.name = 'Depth Of Field / Blur64';
		this._blur16NearRT = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
		this._blur16NearRT.texture.name = 'Depth Of Field / Blur16 / Near';
		this._blur16FarRT = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
		this._blur16FarRT.texture.name = 'Depth Of Field / Blur16 / Far';
		this._compositeRT = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
		this._compositeRT.texture.name = 'Depth Of Field / Composite';
		this._CoCMaterial = new NodeMaterial();
		this._CoCBlurredMaterial = new NodeMaterial();
		this._blur64Material = new NodeMaterial();
		this._blur16Material = new NodeMaterial();
		this._compositeMaterial = new NodeMaterial();
		this._textureNode = texture( this._compositeRT.texture );
		this._CoCTextureNode = texture( this._CoCRT.texture );
		this._CoCBlurNode = gaussianBlur( this._CoCTextureNode, 1, 2 );
		this._blur64TextureNode = texture( this._blur64RT.texture );
		this._blur16NearTextureNode = texture( this._blur16NearRT.texture );
		this._blur16FarTextureNode = texture( this._blur16FarRT.texture );
		this.updateBeforeType = NodeUpdateType.FRAME;
	}
	setSize( width, height ) {
		this._invSize.value.set( 1 / width, 1 / height );
		this._CoCRT.setSize( width, height );
		this._compositeRT.setSize( width, height );
		// blur runs in half resolution
		const halfResX = Math.round( width / 2 );
		const halfResY = Math.round( height / 2 );
		this._CoCBlurredRT.setSize( halfResX, halfResY );
		this._blur64RT.setSize( halfResX, halfResY );
		this._blur16NearRT.setSize( halfResX, halfResY );
		this._blur16FarRT.setSize( halfResX, halfResY );
	}
	getTextureNode() {
		return this._textureNode;
	}
	updateBefore( frame ) {
		const { renderer } = frame;
		// resize
		const map = this.textureNode.value;
		this.setSize( map.image.width, map.image.height );
		// save state
		_rendererState = RendererUtils.resetRendererState( renderer, _rendererState );
		renderer.setClearColor( 0x000000, 0 );
		// coc
		_quadMesh.material = this._CoCMaterial;
		renderer.setRenderTarget( this._CoCRT );
		_quadMesh.name = 'DOF / CoC';
		_quadMesh.render( renderer );
		// blur near field to avoid visible aliased edges when the near field
		// is blended with the background
		this._CoCTextureNode.value = this._CoCRT.textures[ 0 ];
		_quadMesh.material = this._CoCBlurredMaterial;
		renderer.setRenderTarget( this._CoCBlurredRT );
		_quadMesh.name = 'DOF / CoC Blur';
		_quadMesh.render( renderer );
		// blur64 near
		this._CoCTextureNode.value = this._CoCBlurredRT.texture;
		_quadMesh.material = this._blur64Material;
		renderer.setRenderTarget( this._blur64RT );
		_quadMesh.name = 'DOF / Near / Blur64';
		_quadMesh.render( renderer );
		// blur16 near
		_quadMesh.material = this._blur16Material;
		renderer.setRenderTarget( this._blur16NearRT );
		_quadMesh.name = 'DOF / Near / Blur16';
		_quadMesh.render( renderer );
		// blur64 far
		this._CoCTextureNode.value = this._CoCRT.textures[ 1 ];
		_quadMesh.material = this._blur64Material;
		renderer.setRenderTarget( this._blur64RT );
		_quadMesh.name = 'DOF / Far / Blur64';
		_quadMesh.render( renderer );
		// blur16 far
		_quadMesh.material = this._blur16Material;
		renderer.setRenderTarget( this._blur16FarRT );
		_quadMesh.name = 'DOF / Far / Blur16';
		_quadMesh.render( renderer );
		// composite
		_quadMesh.material = this._compositeMaterial;
		renderer.setRenderTarget( this._compositeRT );
		_quadMesh.name = 'DOF / Composite';
		_quadMesh.render( renderer );
		// restore
		RendererUtils.restoreRendererState( renderer, _rendererState );
	}
	setup( builder ) {
		const sharedContext = context( builder.getSharedContext() );
		const kernels = this._generateKernels();
		// CoC, near and far fields
		const CoC = Fn( () => {
			const signedDist = this.viewZNode.negate().sub( this.focusDistanceNode );
			const CoC = smoothstep( 0, this.focalLengthNode, signedDist.abs() );
			return vec2( step( signedDist, 0 ).mul( CoC ), step( 0, signedDist ).mul( CoC ) );
		} );
		const fields = CoC();
		this._CoCMaterial.contextNode = sharedContext;
		this._CoCMaterial.fragmentNode = outputStruct( fields.x, fields.y );
		this._CoCMaterial.needsUpdate = true;
		// blurred CoC for near field
		this._CoCBlurredMaterial.fragmentNode = this._CoCBlurNode;
		this._CoCBlurredMaterial.needsUpdate = true;
		// bokeh 64 blur pass
		const bokeh64 = uniformArray( kernels.points64 );
		const blur64 = Fn( () => {
			const acc = vec3();
			const uvNode = uv();
			const CoC = this._CoCTextureNode.sample( uvNode ).r;
			const sampleStep = this._invSize.mul( this.bokehScaleNode ).mul( CoC );
			Loop( 64, ( { i } ) => {
				const sUV = uvNode.add( sampleStep.mul( bokeh64.element( i ) ) );
				const tap = this.textureNode.sample( sUV );
				acc.addAssign( tap.rgb );
			} );
			acc.divAssign( 64 );
			return vec4( acc, CoC );
		} );
		this._blur64Material.contextNode = sharedContext;
		this._blur64Material.fragmentNode = blur64();
		this._blur64Material.needsUpdate = true;
		// bokeh 16 blur pass
		const bokeh16 = uniformArray( kernels.points16 );
		const blur16 = Fn( () => {
			const uvNode = uv();
			const col = this._blur64TextureNode.sample( uvNode ).toVar();
			const maxVal = col.rgb;
			const CoC = col.a;
			const sampleStep = this._invSize.mul( this.bokehScaleNode ).mul( CoC );
			Loop( 16, ( { i } ) => {
				const sUV = uvNode.add( sampleStep.mul( bokeh16.element( i ) ) );
				const tap = this._blur64TextureNode.sample( sUV );
				maxVal.assign( max( tap.rgb, maxVal ) );
			} );
			return vec4( maxVal, CoC );
		} );
		this._blur16Material.contextNode = sharedContext;
		this._blur16Material.fragmentNode = blur16();
		this._blur16Material.needsUpdate = true;
		// composite
		const composite = Fn( () => {
			const uvNode = uv();
			const near = this._blur16NearTextureNode.sample( uvNode );
			const far = this._blur16FarTextureNode.sample( uvNode );
			const beauty = this.textureNode.sample( uvNode );
			// TODO: applying the bokeh scale to the near field CoC value introduces blending
			// issues around edges of blurred foreground objects when their are rendered above
			// the background. for now, don't apply the bokeh scale to the blend factors. that
			// will cause less blur for objects which are partly out-of-focus (CoC between 0 and 1).
			const blendNear = min( near.a, 0.5 ).mul( 2 );
			const blendFar = min( far.a, 0.5 ).mul( 2 );
			const result = vec4( 0, 0, 0, 1 ).toVar();
			result.rgb = mix( beauty.rgb, far.rgb, blendFar );
			result.rgb = mix( result.rgb, near.rgb, blendNear );
			return result;
		} );
		this._compositeMaterial.contextNode = sharedContext;
		this._compositeMaterial.fragmentNode = composite();
		this._compositeMaterial.needsUpdate = true;
		//
		const properties = builder.getNodeProperties( this );
		properties.textureNode = this.textureNode;
		//
		return this._textureNode;
	}
	_generateKernels() {
		// Vogel's method, see https://www.shadertoy.com/view/4fBXRG
		// this approach allows to generate uniformly distributed sample
		// points in a disc-shaped pattern. Blurring with these samples
		// produces a typical optical lens blur
		const GOLDEN_ANGLE = 2.39996323;
		const SAMPLES = 80;
		const points64 = [];
		const points16 = [];
		let idx64 = 0;
		let idx16 = 0;
		for ( let i = 0; i < SAMPLES; i ++ ) {
			const theta = i * GOLDEN_ANGLE;
			const r = Math.sqrt( i ) / Math.sqrt( SAMPLES );
			const p = new Vector2( r * Math.cos( theta ), r * Math.sin( theta ) );
			if ( i % 5 === 0 ) {
				points16[ idx16 ] = p;
				idx16 ++;
			} else {
				points64[ idx64 ] = p;
				idx64 ++;
			}
		}
		return { points16, points64 };
	}
	dispose() {
		super.dispose();
		this._CoCRT.dispose();
		this._CoCBlurredRT.dispose();
		this._blur64RT.dispose();
		this._blur16NearRT.dispose();
		this._blur16FarRT.dispose();
		this._compositeRT.dispose();
		this._CoCMaterial.dispose();
		this._CoCBlurredMaterial.dispose();
		this._blur64Material.dispose();
		this._blur16Material.dispose();
		this._compositeMaterial.dispose();
		this._CoCBlurNode.dispose();
	}
}
export default DepthOfFieldNode;
export const dof = ( node, viewZNode, focusDistance = 1, focalLength = 1, bokehScale = 1 ) => new DepthOfFieldNode( convertToTexture( node ), nodeObject( viewZNode ), nodeObject( focusDistance ), nodeObject( focalLength ), nodeObject( bokehScale ) );
