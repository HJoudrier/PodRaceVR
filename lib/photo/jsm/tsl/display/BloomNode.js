import { HalfFloatType, RenderTarget, Vector2, Vector3, Node, QuadMesh, NodeMaterial, RendererUtils, NodeUpdateType } from 'three/webgpu';
import { nodeObject, Fn, float, uv, passTexture, uniform, Loop, texture, luminance, smoothstep, mix, vec4, uniformArray, add, int, array, context, safeHalfFloat } from 'three/tsl';
const _quadMesh = /*@__PURE__*/ new QuadMesh();
const _size = /*@__PURE__*/ new Vector2();
const _BlurDirectionX = /*@__PURE__*/ new Vector2( 1.0, 0.0 );
const _BlurDirectionY = /*@__PURE__*/ new Vector2( 0.0, 1.0 );
let _rendererState;
const luminosityHighPass = Fn( ( { input, threshold, smoothWidth } ) => {
	const color = safeHalfFloat( input ).toConst();
	const v = luminance( color.rgb ).toConst();
	const alpha = smoothstep( threshold, threshold.add( smoothWidth ), v ).toConst();
	return mix( vec4( 0 ), color, alpha );
} );
class BloomNode extends Node {
	static get type() {
		return 'BloomNode';
	}
	constructor( inputNode, strength = 1, radius = 0, threshold = 0 ) {
		super( 'vec4' );
		this.inputNode = inputNode;
		this.strength = strength.isNode ? strength : uniform( strength );
		this.radius = radius.isNode ? radius : uniform( radius );
		this.threshold = threshold.isNode ? threshold : uniform( threshold );
		this.smoothWidth = uniform( 0.01 );
		this.bloomTintColors = [ new Vector3( 1, 1, 1 ), new Vector3( 1, 1, 1 ), new Vector3( 1, 1, 1 ), new Vector3( 1, 1, 1 ), new Vector3( 1, 1, 1 ) ];
		this._resolutionScale = 0.5;
		this.highPassFn = luminosityHighPass;
		this._renderTargetsHorizontal = [];
		this._renderTargetsVertical = [];
		this._nMips = 5;
		this._renderTargetBright = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
		this._renderTargetBright.texture.name = 'Unreal Bloom / Bright';
		this._renderTargetBright.texture.generateMipmaps = false;
		//
		for ( let i = 0; i < this._nMips; i ++ ) {
			const renderTargetHorizontal = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
			renderTargetHorizontal.texture.name = 'Unreal Bloom / Horizontal ' + i;
			renderTargetHorizontal.texture.generateMipmaps = false;
			this._renderTargetsHorizontal.push( renderTargetHorizontal );
			const renderTargetVertical = new RenderTarget( 1, 1, { depthBuffer: false, type: HalfFloatType } );
			renderTargetVertical.texture.name = 'Unreal Bloom / Vertical ' + i;
			renderTargetVertical.texture.generateMipmaps = false;
			this._renderTargetsVertical.push( renderTargetVertical );
		}
		this._compositeMaterial = null;
		this._highPassFilterMaterial = null;
		this._separableBlurMaterials = [];
		this._textureNodeBright = texture( this._renderTargetBright.texture );
		this._textureNodeBlur0 = texture( this._renderTargetsVertical[ 0 ].texture );
		this._textureNodeBlur1 = texture( this._renderTargetsVertical[ 1 ].texture );
		this._textureNodeBlur2 = texture( this._renderTargetsVertical[ 2 ].texture );
		this._textureNodeBlur3 = texture( this._renderTargetsVertical[ 3 ].texture );
		this._textureNodeBlur4 = texture( this._renderTargetsVertical[ 4 ].texture );
		this._textureOutput = passTexture( this, this._renderTargetsHorizontal[ 0 ].texture );
		this.updateBeforeType = NodeUpdateType.FRAME;
	}
	getTextureNode() {
		return this._textureOutput;
	}
	setResolutionScale( resolutionScale ) {
		this._resolutionScale = resolutionScale;
		return this;
	}
	getResolutionScale() {
		return this._resolutionScale;
	}
	setSize( width, height ) {
		let resx = Math.floor( width * this._resolutionScale );
		let resy = Math.floor( height * this._resolutionScale );
		this._renderTargetBright.setSize( resx, resy );
		for ( let i = 0; i < this._nMips; i ++ ) {
			this._renderTargetsHorizontal[ i ].setSize( resx, resy );
			this._renderTargetsVertical[ i ].setSize( resx, resy );
			this._separableBlurMaterials[ i ].invSize.value.set( 1 / resx, 1 / resy );
			resx = Math.floor( resx / 2 );
			resy = Math.floor( resy / 2 );
		}
	}
	updateBefore( frame ) {
		const { renderer } = frame;
		_rendererState = RendererUtils.resetRendererState( renderer, _rendererState );
		//
		const size = renderer.getDrawingBufferSize( _size );
		this.setSize( size.width, size.height );
		// 1. Extract bright areas
		renderer.setRenderTarget( this._renderTargetBright );
		_quadMesh.material = this._highPassFilterMaterial;
		_quadMesh.name = 'Bloom / High Pass';
		_quadMesh.render( renderer );
		// 2. Blur all the mips progressively
		let inputRenderTarget = this._renderTargetBright;
		for ( let i = 0; i < this._nMips; i ++ ) {
			_quadMesh.material = this._separableBlurMaterials[ i ];
			this._separableBlurMaterials[ i ].colorTexture.value = inputRenderTarget.texture;
			this._separableBlurMaterials[ i ].direction.value = _BlurDirectionX;
			renderer.setRenderTarget( this._renderTargetsHorizontal[ i ] );
			_quadMesh.name = `Bloom / Blur / Mip ${ i } / Horizontal`;
			_quadMesh.render( renderer );
			this._separableBlurMaterials[ i ].colorTexture.value = this._renderTargetsHorizontal[ i ].texture;
			this._separableBlurMaterials[ i ].direction.value = _BlurDirectionY;
			renderer.setRenderTarget( this._renderTargetsVertical[ i ] );
			_quadMesh.name = `Bloom / Blur / Mip ${ i } / Vertical`;
			_quadMesh.render( renderer );
			inputRenderTarget = this._renderTargetsVertical[ i ];
		}
		// 3. Composite all the mips
		renderer.setRenderTarget( this._renderTargetsHorizontal[ 0 ] );
		_quadMesh.material = this._compositeMaterial;
		_quadMesh.name = 'Bloom / Composite';
		_quadMesh.render( renderer );
		// restore
		RendererUtils.restoreRendererState( renderer, _rendererState );
	}
	setup( builder ) {
		const sharedContext = context( builder.getSharedContext() );
		// luminosity high pass material
		this._highPassFilterMaterial = this._highPassFilterMaterial || new NodeMaterial();
		this._highPassFilterMaterial.contextNode = sharedContext;
		this._highPassFilterMaterial.fragmentNode = this.highPassFn( { input: this.inputNode, threshold: this.threshold, smoothWidth: this.smoothWidth } );
		this._highPassFilterMaterial.name = 'Bloom_highPass';
		this._highPassFilterMaterial.needsUpdate = true;
		// gaussian blur materials
		// These sizes have been changed to account for the altered coefficients-calculation to avoid blockiness,
		// while retaining the same blur-strength. For details see https://github.com/mrdoob/three.js/pull/31528
		const kernelSizeArray = [ 6, 10, 14, 18, 22 ];
		for ( let i = 0; i < this._nMips; i ++ ) {
			this._separableBlurMaterials.push( this._getSeparableBlurMaterial( sharedContext, kernelSizeArray[ i ] ) );
		}
		// composite material
		const bloomFactors = array( [ 1.0, 0.8, 0.6, 0.4, 0.2 ] );
		const bloomTintColors = uniformArray( this.bloomTintColors );
		const compositePass = Fn( () => {
			const color0 = lerpBloomFactor( bloomFactors.element( 0 ), this.radius ).mul( vec4( bloomTintColors.element( 0 ), 1.0 ) ).mul( this._textureNodeBlur0 );
			const color1 = lerpBloomFactor( bloomFactors.element( 1 ), this.radius ).mul( vec4( bloomTintColors.element( 1 ), 1.0 ) ).mul( this._textureNodeBlur1 );
			const color2 = lerpBloomFactor( bloomFactors.element( 2 ), this.radius ).mul( vec4( bloomTintColors.element( 2 ), 1.0 ) ).mul( this._textureNodeBlur2 );
			const color3 = lerpBloomFactor( bloomFactors.element( 3 ), this.radius ).mul( vec4( bloomTintColors.element( 3 ), 1.0 ) ).mul( this._textureNodeBlur3 );
			const color4 = lerpBloomFactor( bloomFactors.element( 4 ), this.radius ).mul( vec4( bloomTintColors.element( 4 ), 1.0 ) ).mul( this._textureNodeBlur4 );
			const sum = color0.add( color1 ).add( color2 ).add( color3 ).add( color4 );
			return sum.mul( this.strength );
		} );
		this._compositeMaterial = this._compositeMaterial || new NodeMaterial();
		this._compositeMaterial.contextNode = sharedContext;
		this._compositeMaterial.fragmentNode = compositePass();
		this._compositeMaterial.name = 'Bloom_comp';
		this._compositeMaterial.needsUpdate = true;
		//
		return this._textureOutput;
	}
	dispose() {
		super.dispose();
		for ( let i = 0; i < this._renderTargetsHorizontal.length; i ++ ) {
			this._renderTargetsHorizontal[ i ].dispose();
		}
		for ( let i = 0; i < this._renderTargetsVertical.length; i ++ ) {
			this._renderTargetsVertical[ i ].dispose();
		}
		this._renderTargetBright.dispose();
		if ( this._highPassFilterMaterial !== null ) this._highPassFilterMaterial.dispose();
		if ( this._compositeMaterial !== null ) this._compositeMaterial.dispose();
		for ( let i = 0; i < this._separableBlurMaterials.length; i ++ ) {
			this._separableBlurMaterials[ i ].dispose();
		}
	}
	_getSeparableBlurMaterial( sharedContext, kernelRadius ) {
		const coefficients = [];
		const sigma = kernelRadius / 3;
		for ( let i = 0; i < kernelRadius; i ++ ) {
			coefficients.push( 0.39894 * Math.exp( - 0.5 * i * i / ( sigma * sigma ) ) / sigma );
		}
		// Merge adjacent taps into single bilinear fetches (linear sampling).
		const centerWeight = coefficients[ 0 ];
		const offsets = [];
		const weights = [];
		for ( let i = 1; i < kernelRadius; i += 2 ) {
			const wa = coefficients[ i ];
			const wb = ( i + 1 ) < kernelRadius ? coefficients[ i + 1 ] : 0;
			const w = wa + wb;
			offsets.push( ( i * wa + ( i + 1 ) * wb ) / w );
			weights.push( w );
		}
		//
		const colorTexture = texture( null );
		const gaussianOffsets = array( offsets );
		const gaussianWeights = array( weights );
		const invSize = uniform( new Vector2() );
		const direction = uniform( new Vector2( 0.5, 0.5 ) );
		const uvNode = uv();
		const sampleTexel = ( uv ) => colorTexture.sample( uv );
		const separableBlurPass = Fn( () => {
			const diffuseSum = sampleTexel( uvNode ).rgb.mul( centerWeight ).toVar();
			Loop( { start: int( 0 ), end: int( offsets.length ), type: 'int', condition: '<' }, ( { i } ) => {
				const w = gaussianWeights.element( i );
				const uvOffset = direction.mul( invSize ).mul( gaussianOffsets.element( i ) );
				const sample1 = sampleTexel( uvNode.add( uvOffset ) ).rgb;
				const sample2 = sampleTexel( uvNode.sub( uvOffset ) ).rgb;
				diffuseSum.addAssign( add( sample1, sample2 ).mul( w ) );
			} );
			return vec4( diffuseSum, 1.0 );
		} );
		const separableBlurMaterial = new NodeMaterial();
		separableBlurMaterial.contextNode = sharedContext;
		separableBlurMaterial.fragmentNode = separableBlurPass();
		separableBlurMaterial.name = 'Bloom_separable';
		separableBlurMaterial.needsUpdate = true;
		// uniforms
		separableBlurMaterial.colorTexture = colorTexture;
		separableBlurMaterial.direction = direction;
		separableBlurMaterial.invSize = invSize;
		return separableBlurMaterial;
	}
}
const lerpBloomFactor = Fn( ( { factor, radius } ) => {
	const mirrorFactor = float( 1.2 ).sub( factor );
	return mix( factor, mirrorFactor, radius );
}, { factor: 'float', radius: 'float', return: 'float' } );
export const bloom = ( node, strength, radius, threshold ) => new BloomNode( nodeObject( node ), strength, radius, threshold );
export default BloomNode;
