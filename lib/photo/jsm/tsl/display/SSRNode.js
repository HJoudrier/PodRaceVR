import { Fn, If, cross, distance, dot, float, getViewPosition, int, luminance, max, min, mix, mul, nodeObject, normalize, outputStruct, passTexture, reference, reflect, struct, sub, texture, textureSize, trunc, uniform, uv, vec2, vec3, vec4, context, isBackgroundDepth, projectionDepth, getScreenPositionAndDepth } from 'three/tsl';
import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, NodeMaterial, NodeUpdateType, QuadMesh, RedFormat, RenderTarget, RendererUtils, Node, Vector2, Vector3 } from 'three/webgpu';
import { bindAnalyticNoise } from '../utils/RNoise.js';
import { ENV_RAY_LENGTH, getSpecularDominantFactor, ggxReflectionSample } from '../utils/SpecularHelpers.js';
import { boxBlur } from './boxBlur.js';
import { traceLinear } from '../utils/traceLinear.js';
const _quadMesh = /*@__PURE__*/ new QuadMesh();
const _size = /*@__PURE__*/ new Vector2();
let _rendererState;
// Maximum ray-march step count; `quality` (0..1) scales it to a fixed per-ray count.
const MAX_STEPS = 64;
class SSRNode extends Node {
	static get type() {
		return 'SSRNode';
	}
	constructor( colorNode, depthNode, normalNode, options = {} ) {
		super( 'vec4' );
		const {
			stochastic = false,
			metalnessNode = null,
			roughnessNode = null,
			reflectNonMetals = false,
			binaryRefine = false
		} = options;
		let camera = options.camera ?? null;
		this.stochastic = stochastic;
		this.colorNode = colorNode;
		this.depthNode = depthNode;
		this.normalNode = normalNode;
		this.metalnessNode = metalnessNode;
		this.roughnessNode = roughnessNode;
		this._reflectNonMetals = reflectNonMetals;
		this.resolutionScale = 1;
		this.updateBeforeType = NodeUpdateType.FRAME;
		this.maxDistance = uniform( 1 );
		this.thickness = uniform( 0.1 );
		this.intensity = uniform( 1 );
		this.screenEdgeFade = uniform( 0.2 );
		this.maxLuminance = uniform( 10 );
		this.quality = uniform( 0.5 );
		this.mirrorBias = uniform( 0 );
		this._blurQuality = 2;
		this._binaryRefine = binaryRefine;
		this._stepExponent = 2;
		//
		if ( camera === null ) {
			if ( this.colorNode.passNode && this.colorNode.passNode.isPassNode === true ) {
				camera = this.colorNode.passNode.camera;
			} else {
				throw new Error( 'THREE.SSRNode: No camera found. ssr() requires a camera.' );
			}
		}
		this.camera = camera;
		this._blurSpread = uniform( 1 );
		this._cameraProjectionMatrix = uniform( camera.projectionMatrix );
		this._cameraProjectionMatrixInverse = uniform( camera.projectionMatrixInverse );
		this._cameraNear = reference( 'near', 'float', camera );
		this._cameraFar = reference( 'far', 'float', camera );
		this._cameraWorldMatrix = uniform( new Matrix4().copy( camera.matrixWorld ) );
		this._cameraWorldPosition = uniform( new Vector3().copy( camera.position ) );
		this._cameraViewMatrix = uniform( new Matrix4().copy( camera.matrixWorld ) );
		this._cameraViewMatrixInverse = uniform( new Matrix4().copy( camera.matrixWorldInverse ) );
		this._resolution = uniform( new Vector2() );
		this._noiseIndex = uniform( 0 );
		this._ssrRenderTarget = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType, count: stochastic === true ? 2 : 1 } );
		this._ssrRenderTarget.texture.name = 'SSR / Reflections';
		if ( stochastic === true ) {
			this._ssrRenderTarget.textures[ 1 ].name = 'SSR / Hit Distance';
			this._ssrRenderTarget.textures[ 1 ].format = RedFormat;
		}
		this._blurRenderTarget = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter } );
		this._blurRenderTarget.texture.name = 'SSR / Blur';
		this._blurRenderTarget.texture.mipmaps.push( {}, {}, {}, {}, {} );
		this._ssrMaterial = new NodeMaterial();
		this._ssrMaterial.name = 'SSRNode.SSR';
		this._ssrFn = null;
		this._sharedContext = null;
		this._blurMaterial = new NodeMaterial();
		this._blurMaterial.name = 'SSRNode.Blur';
		this._copyMaterial = new NodeMaterial();
		this._copyMaterial.name = 'SSRNode.Copy';
		this._textureNode = passTexture( this, this._ssrRenderTarget.texture );
		this._hitDistanceNode = stochastic === true ? passTexture( this, this._ssrRenderTarget.textures[ 1 ] ) : null;
		this._blurEnabled = false;
		this._blurredTextureNode = ( this.stochastic === false && this.roughnessNode !== null ) ? this.getBlurredTextureNode( this.roughnessNode ) : null;
	}
	get stepExponent() {
		return this._stepExponent;
	}
	set stepExponent( value ) {
		if ( value !== this._stepExponent ) {
			this._stepExponent = value;
			this._buildSSRMaterial();
		}
	}
	get blurQuality() {
		return this._blurQuality;
	}
	set blurQuality( value ) {
		if ( value !== this._blurQuality ) {
			this._blurQuality = value;
			// The size is baked into the boxBlur node tree, so rebuild it (recompiles the material).
			if ( this.stochastic === false ) this._buildBlurMaterial();
		}
	}
	_buildBlurMaterial() {
		this._blurMaterial.fragmentNode = boxBlur( texture( this._ssrRenderTarget.texture ), { size: this._blurQuality, separation: this._blurSpread } );
		this._blurMaterial.needsUpdate = true;
	}
	get binaryRefine() {
		return this._binaryRefine;
	}
	set binaryRefine( value ) {
		if ( value !== this._binaryRefine ) {
			this._binaryRefine = value;
			this._buildSSRMaterial();
		}
	}
	get reflectNonMetals() {
		return this._reflectNonMetals;
	}
	set reflectNonMetals( value ) {
		if ( value !== this._reflectNonMetals ) {
			this._reflectNonMetals = value;
			this._buildSSRMaterial();
		}
	}
	_buildSSRMaterial() {
		if ( this._ssrFn === null ) return;
		const result = this._ssrFn();
		this._ssrMaterial.contextNode = context( this._sharedContext );
		this._ssrMaterial.fragmentNode = this.stochastic === true ? outputStruct( result.get( 'color' ), result.get( 'hitDistance' ) ) : result;
		this._ssrMaterial.needsUpdate = true;
	}
	getTextureNode() {
		return ( this.stochastic === false && this.roughnessNode !== null ) ? this._blurredTextureNode : this._textureNode;
	}
	getBlurredTextureNode( roughnessNode ) {
		this._blurEnabled = true;
		const mips = this._blurRenderTarget.texture.mipmaps.length - 1;
		const lod = roughnessNode.mul( roughnessNode ).mul( mips ).clamp( 0, mips );
		return passTexture( this, this._blurRenderTarget.texture ).level( lod );
	}
	getHitDistanceNode() {
		return this._hitDistanceNode;
	}
	setSize( width, height ) {
		width = Math.round( this.resolutionScale * width );
		height = Math.round( this.resolutionScale * height );
		this._resolution.value.set( width, height );
		this._ssrRenderTarget.setSize( width, height );
		this._blurRenderTarget.setSize( width, height );
	}
	updateBefore( frame ) {
		const { renderer } = frame;
		this._cameraWorldMatrix.value.copy( this.camera.matrixWorld );
		this._cameraWorldPosition.value.copy( this.camera.position );
		_rendererState = RendererUtils.resetRendererState( renderer, _rendererState );
		const ssrRenderTarget = this._ssrRenderTarget;
		const blurRenderTarget = this._blurRenderTarget;
		const size = renderer.getDrawingBufferSize( _size );
		_quadMesh.material = this._ssrMaterial;
		this.setSize( size.width, size.height );
		// Advance the noise index once per frame (matches SSGI / Denoise).
		this._noiseIndex.value = ( this._noiseIndex.value + 1 ) % 0x7fffffff;
		// clear
		renderer.setMRT( null );
		renderer.setClearColor( 0x000000, 0 );
		// ssr
		renderer.setRenderTarget( ssrRenderTarget );
		_quadMesh.name = 'SSR / Trace';
		_quadMesh.render( renderer );
		// blur (optional)
		if ( this._blurEnabled === true ) {
			// blur mips but leave the base mip unblurred
			for ( let i = 0; i < blurRenderTarget.texture.mipmaps.length; i ++ ) {
				_quadMesh.material = ( i === 0 ) ? this._copyMaterial : this._blurMaterial;
				this._blurSpread.value = i;
				renderer.setRenderTarget( blurRenderTarget, 0, i );
				_quadMesh.name = `SSR / Blur / Mip ${ i }`;
				_quadMesh.render( renderer );
			}
		}
		// restore
		RendererUtils.restoreRendererState( renderer, _rendererState );
	}
	setup( builder ) {
		const uvNode = uv();
		const pointToLineDistance = Fn( ( [ point, linePointA, linePointB ] ) => {
			// https://mathworld.wolfram.com/Point-LineDistance3-Dimensional.html
			return cross( point.sub( linePointA ), point.sub( linePointB ) ).length().div( linePointB.sub( linePointA ).length() );
		}, { point: 'vec3', linePointA: 'vec3', linePointB: 'vec3', return: 'float' } );
		const pointPlaneDistance = Fn( ( [ point, planePoint, planeNormal ] ) => {
			// https://mathworld.wolfram.com/Point-PlaneDistance.html
			// https://en.wikipedia.org/wiki/Plane_(geometry)
			// http://paulbourke.net/geometry/pointlineplane/
			// planeNormal is already normalized, so the denominator is 1.
			const d = mul( planeNormal.x, planePoint.x ).add( mul( planeNormal.y, planePoint.y ) ).add( mul( planeNormal.z, planePoint.z ) ).negate().toVar();
			const distance = mul( planeNormal.x, point.x ).add( mul( planeNormal.y, point.y ) ).add( mul( planeNormal.z, point.z ) ).add( d );
			return distance;
		}, { point: 'vec3', planePoint: 'vec3', planeNormal: 'vec3', return: 'float' } );
		const sampleDepth = ( uv ) => projectionDepth( this.depthNode.sample( uv ).r, this._cameraNear, this._cameraFar );
		const sampleMarchNoise = this.stochastic === true ? bindAnalyticNoise( this._resolution, 47 ) : null;
		const computeScreenBorderFactor = Fn( ( [ uvCoord, borderWidth ] ) => {
			const border = borderWidth.max( 1e-4 );
			// Distance to the nearest screen edge — uniform falloff at corners.
			const edgeDist = min(
				min( uvCoord.x, float( 1 ).sub( uvCoord.x ) ),
				min( uvCoord.y, float( 1 ).sub( uvCoord.y ) )
			);
			// Two smoothsteps for a softer ease-in-out than a single ramp.
			const t = edgeDist.smoothstep( 0, border );
			return t.smoothstep( 0, 1 ).pow( 0.125 );
		}, { uvCoord: 'vec2', borderWidth: 'float', return: 'float' } );
		const outputs = struct( { color: 'vec4', hitDistance: 'float' } );
		const ssr = Fn( () => {
			const noise = this.stochastic === true ? sampleMarchNoise( uvNode, this._noiseIndex ) : null;
			// reconstruct at the depth texel center
			const depthSize = vec2( textureSize( this.depthNode ) ).toConst();
			const uvPos = uvNode.mul( depthSize ).floor().add( 0.5 ).div( depthSize ).toVar();
			const depth = sampleDepth( uvPos ).toVar();
			// Skip background pixels (cleared far-plane depth); the target is cleared each frame.
			isBackgroundDepth( depth ).discard();
			const viewPosition = getViewPosition( uvPos, depth, this._cameraProjectionMatrixInverse ).toVar();
			const worldPosition = this._cameraWorldMatrix.mul( vec4( viewPosition, 1.0 ) ).xyz.toVar();
			const viewNormal = this.normalNode.rgb.toVar();
			const viewIncidentDir = ( ( this.camera.isPerspectiveCamera ) ? normalize( viewPosition ) : vec3( 0, 0, - 1 ) ).toVar();
			// The node system samples the metalness/roughness textures at the current uv,
			// so no explicit sample() is needed here.
			if ( this.stochastic === false && this._reflectNonMetals === false ) {
				float( this.metalnessNode ).lessThanEqual( 0.0 ).discard();
			}
			const roughness = float( this.roughnessNode ?? 0 );
			const glossiness = min( roughness.div( 0.25 ), 1 ).oneMinus();
			const hitBorderWidth = this.screenEdgeFade.mul( glossiness );
			const V = viewIncidentDir.negate().normalize().toVar();
			// the material applies its BRDF, so the rays gather plain radiance
			let viewReflectDir, specDominantFactor;
			if ( this.stochastic === false ) {
				viewReflectDir = reflect( viewIncidentDir, viewNormal ).normalize().toVar();
				specDominantFactor = float( 1 );
			} else {
				const Xi = noise.toVar();
				// mirror bias trades the unbiased GGX lobe for lower variance
				Xi.y.assign( mix( Xi.y, 0.0, this.mirrorBias.mul( Xi.w.sqrt() ) ) );
				viewReflectDir = ggxReflectionSample( viewNormal, V, roughness, Xi ).toVar();
				// Sometimes the GGX sample is facing away from the surface, so we need to re-sample.
				If( viewReflectDir.dot( viewNormal ).lessThan( 0 ), () => {
					viewReflectDir.assign( ggxReflectionSample( viewNormal, V, roughness, Xi.add( Xi.mul( 7 ) ).fract() ) );
				} );
				specDominantFactor = getSpecularDominantFactor( dot( viewNormal, V ).max( 0 ), roughness ).toVar();
			}
			const maxReflectRayLen = this.maxDistance.div( dot( viewIncidentDir.negate(), viewNormal ).max( 1e-4 ) ).toVar();
			const d1viewPosition = viewPosition.add( viewReflectDir.mul( maxReflectRayLen ) ).toVar();
			// Camera type is fixed at build time, so guard the near-plane clamp with a JS branch
			// rather than a runtime uniform (the orthographic case compiles it out entirely).
			if ( this.camera.isPerspectiveCamera ) {
				If( d1viewPosition.z.greaterThan( this._cameraNear.negate() ), () => {
					const t = sub( this._cameraNear.negate(), viewPosition.z ).div( viewReflectDir.z );
					d1viewPosition.assign( viewPosition.add( viewReflectDir.mul( t ) ) );
				} );
			}
			// the ray in UV and projected depth, where it is linear, clipped to the screen so all steps land on visible texels
			const origin = vec3( uvPos, depth ).toConst();
			const rayEnd = getScreenPositionAndDepth( d1viewPosition, this._cameraProjectionMatrix ).toConst();
			const extent = rayEnd.xy.sub( uvPos ).toConst();
			const exitT = vec2(
				extent.x.greaterThanEqual( 0 ).select( uvPos.x.oneMinus(), uvPos.x ),
				extent.y.greaterThanEqual( 0 ).select( uvPos.y.oneMinus(), uvPos.y )
			).div( extent.abs().max( 1e-9 ) );
			const end = mix( origin, rayEnd, min( exitT.x, exitT.y ).min( 1 ) ).toConst();
			// dominant-axis ray length in texels (used for the per-step floor below)
			const pixels = end.xy.sub( uvPos ).mul( this._resolution ).abs().toConst();
			const rayLen = max( pixels.x, pixels.y ).max( 1 ).toVar();
			// Blur traces a single mirror ray, so spend steps in proportion to the ray's screen-space
			// length (cheap for the short rays that dominate). Scatter needs a fixed, bounded count for
			// coherent stochastic sampling; each step then spans the whole ray as rayVec / totalStep.
			const totalStep = int( this.stochastic === false
				? trunc( max( pixels.x, pixels.y ).mul( this.quality.clamp() ) ).max( int( 1 ) ).toConst()
				: this.quality.clamp().mul( MAX_STEPS ).max( float( 1 ) ) ).toConst();
			const uvPixelStepX = vec2( this._resolution.x.reciprocal(), float( 0 ) ).toVar();
			const output = vec4( 0 ).toVar();
			const hitDistance = this.stochastic === true ? float( 0 ).toVar() : null;
			const hit = float( 0 ).toVar();
			// Ray parameter s ∈ [0,1] for step `idx`. Blur marches uniformly (matching the original loop:
			// one ~texel step per iteration). Scatter uses an exponential remap `(idx/steps)^stepExponent`
			// that concentrates samples near the origin, floored to ≥1 texel/step; `jitter` dissolves banding.
			const sampleFraction = this.stochastic === false
				? ( idx ) => idx.div( totalStep )
				: ( idx ) => max(
					idx.add( noise.z.sub( 0.5 ) ).div( totalStep ).pow( this.stepExponent ),
					idx.div( rayLen )
				);
			// Trace toward d1, looking for an intersection with the depth buffer.
			const near = this._cameraNear;
			const far = this._cameraFar;
			// view-space point on the ray at s, the ray is linear in UV and projected depth
			const rayPointAt = ( s ) => getViewPosition( mix( origin.xy, end.xy, s ), mix( origin.z, end.z, s ), this._cameraProjectionMatrixInverse );
			// the distance of the surface at a depth from the ray and the thickness it has to be within
			const reach = ( uvS, raw ) => {
				const d = projectionDepth( raw, near, far );
				const vP = getViewPosition( uvS, d, this._cameraProjectionMatrixInverse );
				const minThickness = getViewPosition( uvS.add( uvPixelStepX ), d, this._cameraProjectionMatrixInverse ).x.sub( vP.x ).mul( 3 );
				return { d, away: pointToLineDistance( vP, viewPosition, d1viewPosition ), tk: max( minThickness, this.thickness ) };
			};
			const result = traceLinear( this.depthNode, origin, end, {
				steps: totalStep.sub( 1 ),
				parameter: ( index ) => sampleFraction( index.add( 1 ) ),
				near,
				far,
				refine: this.binaryRefine,
				acceptHit: ( uvS, s, raw, lastS ) => {
					// Gate by thickness so an occluder gap doesn't end the trace, and by the normal so the ray
					// reflects off a surface facing it.
					const { d, away, tk } = reach( uvS, raw );
					// A hit that gets refined may use a wider coarse tolerance.
					const tolerance = lastS !== undefined ? max( tk, distance( rayPointAt( lastS ), rayPointAt( s ) ) ) : tk;
					return isBackgroundDepth( d ).not()
						.and( away.lessThanEqual( tolerance ) )
						.and( dot( viewReflectDir, this.normalNode.sample( uvS ).rgb ).lessThan( 0 ) );
				},
				refineHit: ( uvS ) => dot( viewReflectDir, this.normalNode.sample( uvS ).rgb ).lessThan( 0 )
			} );
			const hitUvS = result.uv;
			const hitD = projectionDepth( result.depth, near, far ).toConst();
			If( result.hit, () => {
				// Shade the hit, reusing the depth fetched during the march (or refinement).
				const uvS = hitUvS;
				const vP = getViewPosition( uvS, hitD, this._cameraProjectionMatrixInverse ).toVar();
				// In blur mode the ratio² falloff re-grows past maxDistance, so over-range hits are
				// misses. The scatter path bounds reach via ray length, so every hit shades.
				const distancePointPlane = this.stochastic === false ? pointPlaneDistance( vP, viewPosition, viewNormal ).toVar() : float( 0 );
				const withinRange = distancePointPlane.lessThanEqual( this.maxDistance ).toVar();
				If( withinRange, () => {
					// the alpha of a reprojected beauty is its history support, zero where it is missing
					const reflectColor = this.colorNode.sample( uvS ).toConst();
					let weightedColor = reflectColor.rgb.mul( reflectColor.a );
					let coverage = reflectColor.a;
					if ( this.stochastic === true ) {
						// near the screen borders the material's environment takes over
						const borderFactor = computeScreenBorderFactor( uvS, hitBorderWidth ).toConst();
						weightedColor = weightedColor.mul( borderFactor );
						coverage = coverage.mul( borderFactor );
					} else {
						// the mirror path fades hits out toward maxDistance
						const ratio = float( 1 ).sub( distancePointPlane.div( this.maxDistance ) ).toVar();
						const fade = ratio.mul( ratio ).toConst();
						weightedColor = weightedColor.mul( fade );
						// the fade exceeds 1 for a hit behind the plane of the surface
						coverage = coverage.mul( fade.min( 1 ) );
					}
					hit.assign( 1 );
					output.assign( vec4( weightedColor, coverage ) );
					if ( this.stochastic === true ) {
						const hitWorldPosition = this._cameraWorldMatrix.mul( vec4( vP, 1.0 ) ).xyz;
						hitDistance.assign( distance( worldPosition, hitWorldPosition ).mul( specDominantFactor ) );
					}
				} );
			} );
			// a miss leaves the output empty, so the material's environment fills it
			if ( this.stochastic === true ) {
				If( hit.equal( 0 ), () => {
					hitDistance.assign( ENV_RAY_LENGTH );
				} );
			}
			const lum = luminance( output.rgb ).max( 1e-4 ).toVar();
			output.rgb.mulAssign( this.maxLuminance.div( lum ).min( 1 ) );
			// scale the reflection color by the user-controlled intensity
			output.rgb.mulAssign( this.intensity );
			output.a.mulAssign( this.intensity );
			return this.stochastic === true ? outputs( output.max( 0 ), hitDistance ) : output.max( 0 );
		} );
		this._ssrFn = ssr;
		this._sharedContext = builder.getSharedContext();
		this._buildSSRMaterial();
		const reflectionBuffer = texture( this._ssrRenderTarget.texture );
		if ( this.stochastic === false ) {
			this._buildBlurMaterial();
		}
		this._copyMaterial.fragmentNode = reflectionBuffer;
		this._copyMaterial.needsUpdate = true;
		//
		return this.getTextureNode();
	}
	getRenderTarget() {
		return this._ssrRenderTarget;
	}
	dispose() {
		super.dispose();
		this._ssrRenderTarget.dispose();
		this._blurRenderTarget.dispose();
		this._ssrMaterial.dispose();
		this._blurMaterial.dispose();
		this._copyMaterial.dispose();
	}
}
export default SSRNode;
export const ssr = ( colorNode, depthNode, normalNode, options = {} ) => new SSRNode(
	nodeObject( colorNode ),
	nodeObject( depthNode ),
	nodeObject( normalNode ),
	options
);
