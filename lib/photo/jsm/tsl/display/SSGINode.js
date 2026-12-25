import { RenderTarget, Vector2, Node, QuadMesh, NodeMaterial, RendererUtils, MathUtils, RGBFormat, RedFormat, UnsignedInt101111Type, UnsignedByteType } from 'three/webgpu';
import { clamp, normalize, reference, Fn, NodeUpdateType, uniform, vec4, passTexture, uv, getViewPosition, screenCoordinate, float, sub, fract, dot, vec2, rand, vec3, Loop, mul, PI, cos, sin, uint, cross, acos, sign, pow, luminance, If, max, abs, Break, sqrt, HALF_PI, div, ceil, shiftRight, convertToTexture, bool, getNormalFromDepth, countOneBits, interleavedGradientNoise, outputStruct, context, isBackgroundDepth, min, projectionDepth, textureSize, depthToViewZ } from 'three/tsl';
const _quadMesh = /*@__PURE__*/ new QuadMesh();
const _size = /*@__PURE__*/ new Vector2();
// From Activision GTAO paper: https://www.activision.com/cdn/research/s2016_pbs_activision_occlusion.pptx
const _temporalRotations = [ 60, 300, 180, 240, 120, 0 ];
const _spatialOffsets = [ 0, 0.5, 0.25, 0.75 ];
let _rendererState;
class SSGINode extends Node {
	static get type() {
		return 'SSGINode';
	}
	constructor( beautyNode, depthNode, normalNode, camera ) {
		super( 'vec4' );
		this.beautyNode = beautyNode;
		this.depthNode = depthNode;
		this.normalNode = normalNode;
		this.resolutionScale = 1;
		this.updateBeforeType = NodeUpdateType.FRAME;
		this.sliceCount = uniform( 1, 'uint' );
		this.stepCount = uniform( 12, 'uint' );
		this.aoIntensity = uniform( 1, 'float' );
		this.giIntensity = uniform( 10, 'float' );
		this.radius = uniform( 12, 'float' );
		this.useScreenSpaceSampling = uniform( true, 'bool' );
		this.expFactor = uniform( 2, 'float' );
		this.thickness = uniform( 1, 'float' );
		this.useLinearThickness = uniform( false, 'bool' );
		this.backfaceLighting = uniform( 0, 'float' );
		this.useTemporalFiltering = true;
		// private uniforms
		this._resolution = uniform( new Vector2() );
		this._halfProjScale = uniform( 1 );
		this._temporalDirection = uniform( 0 );
		this._temporalOffset = uniform( 0 );
		this._resolutionScale = uniform( 0 );
		this._cameraProjectionMatrix = uniform( camera.projectionMatrix );
		this._cameraProjectionMatrixInverse = uniform( camera.projectionMatrixInverse );
		this._cameraNear = reference( 'near', 'float', camera );
		this._cameraFar = reference( 'far', 'float', camera );
		this._camera = camera;
		this._ssgiRenderTarget = new RenderTarget( 1, 1, { depthBuffer: false, count: 2 } );
		const aoTexture = this._ssgiRenderTarget.textures[ 0 ];
		aoTexture.name = 'SSGI / AO';
		aoTexture.type = UnsignedByteType;
		aoTexture.format = RedFormat;
		const giTexture = this._ssgiRenderTarget.textures[ 1 ];
		giTexture.name = 'SSGI / GI';
		giTexture.type = UnsignedInt101111Type;
		giTexture.format = RGBFormat;
		this._material = new NodeMaterial();
		this._material.name = 'SSGI';
		this._aoNode = passTexture( this, this._ssgiRenderTarget.textures[ 0 ] );
		this._giNode = passTexture( this, this._ssgiRenderTarget.textures[ 1 ] );
	}
	getAONode() {
		return this._aoNode;
	}
	getGINode() {
		return this._giNode;
	}
	setSize( width, height ) {
		width = Math.round( this.resolutionScale * width );
		height = Math.round( this.resolutionScale * height );
		this._resolutionScale.value = this.resolutionScale;
		this._resolution.value.set( width, height );
		this._ssgiRenderTarget.setSize( width, height );
		this._halfProjScale.value = height / ( Math.tan( this._camera.fov * MathUtils.DEG2RAD * 0.5 ) * 2 ) * 0.5;
	}
	updateBefore( frame ) {
		const { renderer } = frame;
		_rendererState = RendererUtils.resetRendererState( renderer, _rendererState );
		//
		const size = renderer.getDrawingBufferSize( _size );
		this.setSize( size.width, size.height );
		// update temporal uniforms
		if ( this.useTemporalFiltering === true ) {
			const frameId = frame.frameId;
			this._temporalDirection.value = _temporalRotations[ frameId % 6 ] / 360;
			this._temporalOffset.value = _spatialOffsets[ frameId % 4 ];
		} else {
			this._temporalDirection.value = 1;
			this._temporalOffset.value = 1;
		}
		//
		_quadMesh.material = this._material;
		_quadMesh.name = 'SSGI';
		// clear (white for the AO attachement)
		renderer.setClearColor( 0xffffff, 1 );
		// gi
		renderer.setRenderTarget( this._ssgiRenderTarget );
		_quadMesh.render( renderer );
		// restore
		RendererUtils.restoreRendererState( renderer, _rendererState );
	}
	setup( builder ) {
		const renderer = builder.renderer;
		if ( renderer.backend.isWebGPUBackend === true && renderer.hasFeature( 'rg11b10ufloat-renderable' ) === false ) {
			console.error( 'THREE.SSGINode: The device does not support the "rg11b10ufloat-renderable" feature which is required for SSGI.' );
		}
		const uvNode = uv();
		const MAX_RAY = uint( 32 );
		const globalOccludedBitfield = uint( 0 );
		const sampleDepth = ( uv ) => projectionDepth( this.depthNode.sample( uv ).r, this._cameraNear, this._cameraFar );
		const sampleNormal = ( uv ) => ( this.normalNode !== null ) ? this.normalNode.sample( uv ).rgb.normalize() : getNormalFromDepth( uv, this.depthNode.value, this._cameraProjectionMatrixInverse );
		const sampleBeauty = ( uv ) => this.beautyNode.sample( uv );
		// From Activision GTAO paper: https://www.activision.com/cdn/research/s2016_pbs_activision_occlusion.pptx
		const spatialOffsets = Fn( ( [ position ] ) => {
			return float( 0.25 ).mul( sub( position.y, position.x ).bitAnd( 3 ) );
		}, { position: 'vec2', return: 'float' } );
		const GTAOFastAcos = Fn( ( [ value ] ) => {
			const outVal = abs( value ).mul( float( - 0.156583 ) ).add( HALF_PI );
			outVal.mulAssign( sqrt( abs( value ).oneMinus() ) );
			const x = value.x.greaterThanEqual( 0 ).select( outVal.x, PI.sub( outVal.x ) );
			const y = value.y.greaterThanEqual( 0 ).select( outVal.y, PI.sub( outVal.y ) );
			return vec2( x, y );
		}, { value: 'vec2', return: 'vec2' } );
		const horizonSampling = Fn( ( [ directionIsRight, stepRadius, radiusVS, viewPosition, slideDirTexelSize, initialRayStep, uvNode, viewDir, viewNormal, n ] ) => {
			const STEP_COUNT = this.stepCount.toConst();
			const EXP_FACTOR = this.expFactor.toConst();
			const THICKNESS = this.thickness.toConst();
			const BACKFACE_LIGHTING = this.backfaceLighting.toConst();
			const uvDirection = directionIsRight.select( vec2( 1, - 1 ), vec2( - 1, 1 ) ); // Port note: Because of different uv conventions, uv-y has a different sign
			const samplingDirection = directionIsRight.select( 1, - 1 );
			const color = vec3( 0 );
			Loop( { start: uint( 0 ), end: STEP_COUNT, type: 'uint', condition: '<' }, ( { i } ) => {
				const offset = pow( abs( mul( stepRadius, float( i ).add( initialRayStep ) ).div( radiusVS ) ), EXP_FACTOR ).mul( radiusVS ).toConst();
				const uvOffset = slideDirTexelSize.mul( max( offset, float( i ).add( 1 ) ) ).toConst();
				const sampleUV = uvNode.add( uvOffset.mul( uvDirection ) ).toConst();
				If( sampleUV.x.lessThanEqual( 0 ).or( sampleUV.y.lessThanEqual( 0 ) ).or( sampleUV.x.greaterThanEqual( 1 ) ).or( sampleUV.y.greaterThanEqual( 1 ) ), () => {
					Break();
				} );
				const sampleViewPosition = getViewPosition( sampleUV, sampleDepth( sampleUV ), this._cameraProjectionMatrixInverse ).toConst();
				const pixelToSample = sampleViewPosition.sub( viewPosition ).normalize().toConst();
				const linearThicknessMultiplier = this.useLinearThickness.select( sampleViewPosition.z.negate().div( this._cameraFar ).clamp().mul( 100 ), float( 1 ) );
				const pixelToSampleBackface = normalize( sampleViewPosition.sub( linearThicknessMultiplier.mul( viewDir ).mul( THICKNESS ) ).sub( viewPosition ) );
				let frontBackHorizon = vec2( dot( pixelToSample, viewDir ), dot( pixelToSampleBackface, viewDir ) );
				frontBackHorizon = GTAOFastAcos( clamp( frontBackHorizon, - 1, 1 ) );
				frontBackHorizon = clamp( div( mul( samplingDirection, frontBackHorizon.negate() ).sub( n.sub( HALF_PI ) ), PI ) ); // Port note: subtract half pi instead of adding it
				frontBackHorizon = directionIsRight.select( frontBackHorizon.yx, frontBackHorizon.xy ); // Front/Back get inverted depending on angle
				// inline ComputeOccludedBitfield() for easier debugging
				const minHorizon = frontBackHorizon.x.toConst();
				const maxHorizon = frontBackHorizon.y.toConst();
				const startHorizonInt = uint( frontBackHorizon.mul( float( MAX_RAY ) ) ).toConst();
				const angleHorizonInt = uint( ceil( maxHorizon.sub( minHorizon ).mul( float( MAX_RAY ) ) ) ).toConst();
				const angleHorizonBitfield = angleHorizonInt.greaterThan( uint( 0 ) ).select( uint( shiftRight( uint( 0xFFFFFFFF ), uint( 32 ).sub( MAX_RAY ).add( MAX_RAY.sub( angleHorizonInt ) ) ) ), uint( 0 ) ).toConst();
				let currentOccludedBitfield = angleHorizonBitfield.shiftLeft( startHorizonInt );
				currentOccludedBitfield = currentOccludedBitfield.bitAnd( globalOccludedBitfield.bitNot() );
				globalOccludedBitfield.assign( globalOccludedBitfield.bitOr( currentOccludedBitfield ) );
				const numOccludedZones = countOneBits( currentOccludedBitfield );
				//
				If( numOccludedZones.greaterThan( 0 ), () => { // If a ray hit the sample, that sample is visible from shading point
					const lightColor = sampleBeauty( sampleUV ).rgb;
					If( luminance( lightColor ).greaterThan( 0.001 ), () => { // Continue if there is light at that location (intensity > 0)
						const lightDirectionVS = normalize( pixelToSample );
						const normalDotLightDirection = clamp( dot( viewNormal, lightDirectionVS ) );
						If( normalDotLightDirection.greaterThan( 0.001 ), () => { // Continue if light is facing surface normal
							const lightNormalVS = sampleNormal( sampleUV );
							// Intensity of outgoing light in the direction of the shading point
							let lightNormalDotLightDirection = dot( lightNormalVS, lightDirectionVS.negate() );
							const d = sign( lightNormalDotLightDirection ).lessThan( 0 ).select( abs( lightNormalDotLightDirection ).mul( BACKFACE_LIGHTING ), abs( lightNormalDotLightDirection ) );
							lightNormalDotLightDirection = BACKFACE_LIGHTING.greaterThan( 0 ).and( dot( lightNormalVS, viewDir ).greaterThan( 0 ) ).select( d, clamp( lightNormalDotLightDirection ) );
							color.rgb.addAssign( float( numOccludedZones ).div( float( MAX_RAY ) ).mul( lightColor ).mul( normalDotLightDirection ).mul( lightNormalDotLightDirection ) );
						} );
					} );
				} );
			} );
			return color;
		} );
		const gi = Fn( () => {
			const depth = float( 0 ).toVar();
			const normalUV = uvNode.toVar();
			If( this._resolutionScale.lessThan( 1 ), () => {
				// Use the nearest depth texel to avoid banding. At silhouettes (view-space depth difference above 1%), take the
				// normal from that texel to avoid dark rims. At creases, keep the blended normal to avoid jumpy noise.
				const g = this.depthNode.gather().sample( uvNode ).toConst();
				const minD = min( min( g.x, g.y ), min( g.z, g.w ) ).toConst();
				const maxD = max( max( g.x, g.y ), max( g.z, g.w ) ).toConst();
				const d = builder.renderer.reversedDepthBuffer === true ? maxD : minD;
				depth.assign( projectionDepth( d, this._cameraNear, this._cameraFar ) );
				const minViewZ = depthToViewZ( minD, this._cameraNear, this._cameraFar, this._camera ).toConst();
				const maxViewZ = depthToViewZ( maxD, this._cameraNear, this._cameraFar, this._camera ).toConst();
				If( minViewZ.div( maxViewZ ).sub( 1 ).abs().greaterThan( 0.01 ), () => {
					const size = vec2( textureSize( this.depthNode, 0 ) ).toConst();
					const offset = g.w.equal( d ).select( vec2( 0.5, 0.5 ), g.z.equal( d ).select( vec2( 1.5, 0.5 ), g.y.equal( d ).select( vec2( 1.5, 1.5 ), vec2( 0.5, 1.5 ) ) ) ).toConst();
					normalUV.assign( uvNode.mul( size ).sub( 0.5 ).floor().add( offset ).div( size ) );
				} );
			} ).Else( () => {
				depth.assign( sampleDepth( uvNode ) );
			} );
			isBackgroundDepth( depth ).discard();
			const viewPosition = getViewPosition( uvNode, depth, this._cameraProjectionMatrixInverse ).toVar();
			const viewNormal = sampleNormal( normalUV ).toVar();
			const viewDir = normalize( viewPosition.xyz.negate() ).toVar();
			//
			const noiseOffset = spatialOffsets( screenCoordinate );
			const noiseDirection = interleavedGradientNoise( screenCoordinate );
			const noiseJitterIdx = this._temporalDirection.mul( 0.02 ); // Port: Add noiseJitterIdx here for slightly better noise convergence with TRAA (see #31890 for more details)
			const initialRayStep = fract( noiseOffset.add( this._temporalOffset ) ).add( rand( uvNode.add( noiseJitterIdx ) ).mul( 2 ).sub( 1 ) ); // SSRT3 jitter: ( rand * 2 - 1 ) in [ - 1, 1 )
			const ao = float( 0 );
			const color = vec3( 0 );
			const ROTATION_COUNT = this.sliceCount.toConst();
			const STEP_COUNT = this.stepCount.toConst();
			const AO_INTENSITY = this.aoIntensity.toConst();
			const GI_INTENSITY = this.giIntensity.toConst();
			const RADIUS = this.radius.toConst();
			const stepRadius = float( 0 ).toVar();
			If( this.useScreenSpaceSampling, () => {
				stepRadius.assign( RADIUS.mul( this._resolution.x.div( 2 ) ).div( float( 16 ) ) ); // SSRT3 has a bug where stepRadius is divided by STEP_COUNT twice; fix here
			} ).Else( () => {
				stepRadius.assign( max( RADIUS.mul( this._halfProjScale ).div( viewPosition.z.negate() ), float( STEP_COUNT ) ) ); // Port note: viewZ is negative so a negate is required
			} );
			stepRadius.divAssign( float( STEP_COUNT ).add( 1 ) );
			const radiusVS = max( 1, float( STEP_COUNT.sub( 1 ) ) ).mul( stepRadius ).toConst();
			//
			Loop( { start: uint( 0 ), end: ROTATION_COUNT, type: 'uint', condition: '<' }, ( { i } ) => {
				const rotationAngle = mul( float( i ).add( noiseDirection ).add( this._temporalDirection ), PI.div( float( ROTATION_COUNT ) ) ).toConst();
				const sliceDir = vec3( vec2( cos( rotationAngle ), sin( rotationAngle ) ), 0 ).toConst();
				const slideDirTexelSize = sliceDir.xy.mul( float( 1 ).div( this._resolution ) ).toConst();
				const planeNormal = normalize( cross( sliceDir, viewDir ) ).toConst();
				const tangent = cross( viewDir, planeNormal ).toConst();
				const projectedNormal = viewNormal.sub( planeNormal.mul( dot( viewNormal, planeNormal ) ) ).toConst();
				const projectedNormalNormalized = normalize( projectedNormal ).toConst();
				const cos_n = clamp( dot( projectedNormalNormalized, viewDir ), - 1, 1 ).toConst();
				const n = sign( dot( projectedNormal, tangent ) ).negate().mul( acos( cos_n ) ).toConst();
				globalOccludedBitfield.assign( 0 );
				color.addAssign( horizonSampling( bool( true ), stepRadius, radiusVS, viewPosition, slideDirTexelSize, initialRayStep, uvNode, viewDir, viewNormal, n ) );
				color.addAssign( horizonSampling( bool( false ), stepRadius, radiusVS, viewPosition, slideDirTexelSize, initialRayStep, uvNode, viewDir, viewNormal, n ) );
				ao.addAssign( float( countOneBits( globalOccludedBitfield ) ).div( float( MAX_RAY ) ) );
			} );
			ao.divAssign( float( ROTATION_COUNT ) );
			ao.assign( pow( ao.clamp().oneMinus(), AO_INTENSITY ).clamp() );
			color.divAssign( float( ROTATION_COUNT ) );
			color.mulAssign( GI_INTENSITY );
			// scale color based on luminance
			const maxLuminance = float( 7 ).toConst(); // 7 represent a HDR luminance value
			const currentLuminance = luminance( color );
			const scale = currentLuminance.greaterThan( maxLuminance ).select( maxLuminance.div( currentLuminance ), float( 1 ) );
			color.mulAssign( scale );
			return vec4( color, ao );
		} );
		const result = gi();
		this._material.contextNode = context( builder.getSharedContext() );
		this._material.fragmentNode = outputStruct( result.w, result.xyz );
		this._material.needsUpdate = true;
		//
		return this._aoNode;
	}
	dispose() {
		super.dispose();
		this._ssgiRenderTarget.dispose();
		this._material.dispose();
	}
}
export default SSGINode;
export const ssgi = ( beautyNode, depthNode, normalNode, camera ) => new SSGINode( convertToTexture( beautyNode ), depthNode, normalNode, camera );
