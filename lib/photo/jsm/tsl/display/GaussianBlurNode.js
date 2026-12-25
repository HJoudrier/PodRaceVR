import { FloatType, LinearFilter, RenderTarget, Vector2, NodeMaterial, RendererUtils, QuadMesh, Node, NodeUpdateType, warnOnce } from 'three/webgpu';
import { Fn, uv, uniform, convertToTexture, vec2, vec4, passTexture, premultiplyAlpha, unpremultiplyAlpha, context, texture } from 'three/tsl';
const _quadMesh = /*@__PURE__*/ new QuadMesh();
let _rendererState;
class GaussianBlurNode extends Node {
	static get type() {
		return 'GaussianBlurNode';
	}
	constructor( textureNode, directionNode = null, sigma = 4, options = {} ) {
		super( 'vec4' );
		this.textureNode = textureNode;
		this.directionNode = directionNode;
		this.sigma = sigma;
		this._invSize = uniform( new Vector2() );
		this._horizontalRT = new RenderTarget( 1, 1, { depthBuffer: false } );
		this._horizontalRT.texture.name = 'Gaussian Blur / Horizontal';
		this._verticalRT = new RenderTarget( 1, 1, { depthBuffer: false } );
		this._verticalRT.texture.name = 'Gaussian Blur / Vertical';
		this._textureNode = passTexture( this, this._verticalRT.texture );
		this._textureNode.uvNode = textureNode.uvNode;
		this._hMaterial = null;
		this._vMaterial = null;
		this.updateBeforeType = NodeUpdateType.FRAME;
		this.resolutionScale = options.resolutionScale || 1;
		this.premultipliedAlpha = options.premultipliedAlpha || false;
		this.isGaussianBlurNode = true;
	}
	setSize( width, height ) {
		width = Math.max( Math.round( width * this.resolutionScale ), 1 );
		height = Math.max( Math.round( height * this.resolutionScale ), 1 );
		this._invSize.value.set( 1 / width, 1 / height );
		this._horizontalRT.setSize( width, height );
		this._verticalRT.setSize( width, height );
	}
	updateBefore( frame ) {
		const { renderer } = frame;
		_rendererState = RendererUtils.resetRendererState( renderer, _rendererState );
		//
		const map = this.textureNode.value;
		_quadMesh.material = this._hMaterial;
		this.setSize( map.image.width, map.image.height );
		const textureType = map.type;
		this._horizontalRT.texture.type = textureType;
		this._verticalRT.texture.type = textureType;
		// horizontal
		renderer.setRenderTarget( this._horizontalRT );
		_quadMesh.name = 'Gaussian Blur / Horizontal';
		_quadMesh.render( renderer );
		// vertical
		_quadMesh.material = this._vMaterial;
		renderer.setRenderTarget( this._verticalRT );
		_quadMesh.name = 'Gaussian Blur / Vertical';
		_quadMesh.render( renderer );
		// restore
		RendererUtils.restoreRendererState( renderer, _rendererState );
	}
	getTextureNode() {
		return this._textureNode;
	}
	setup( builder ) {
		const uvNode = uv();
		const directionNode = vec2( this.directionNode || 1 );
		const blur = Fn( ( [ textureNode, passDirection ] ) => {
			let sampleTexture, output;
			if ( this.premultipliedAlpha ) {
				// https://lisyarus.github.io/blog/posts/blur-coefficients-generator.html
				sampleTexture = ( uv ) => premultiplyAlpha( textureNode.sample( uv ) );
				output = ( color ) => unpremultiplyAlpha( color );
			} else {
				sampleTexture = ( uv ) => textureNode.sample( uv );
				output = ( color ) => color;
			}
			const kernelSize = 3 + ( 2 * this.sigma );
			const gaussianCoefficients = this._getCoefficients( kernelSize );
			const uvStep = directionNode.mul( passDirection ).mul( this._invSize );
			const diffuseSum = vec4( sampleTexture( uvNode ).mul( gaussianCoefficients[ 0 ] ) ).toVar();
			const merge = this._canMergeTaps( textureNode.value );
			const taps = this._getTaps( gaussianCoefficients, merge );
			for ( const { offset, weight } of taps ) {
				const uvOffset = uvStep.mul( offset ).toVar();
				const sample1 = sampleTexture( uvNode.add( uvOffset ) );
				const sample2 = sampleTexture( uvNode.sub( uvOffset ) );
				diffuseSum.addAssign( sample1.add( sample2 ).mul( weight ) );
			}
			return output( diffuseSum );
		} );
		//
		const hTextureNode = this.textureNode;
		this._hMaterial = this._hMaterial || ( new NodeMaterial() );
		this._hMaterial.contextNode = context( builder.getSharedContext() );
		this._hMaterial.fragmentNode = blur( hTextureNode, vec2( 1, 0 ) );
		this._hMaterial.name = 'Gaussian_blur_horizontal';
		this._hMaterial.needsUpdate = true;
		const vTextureNode = texture( this._horizontalRT.texture, uv() );
		this._vMaterial = this._vMaterial || new NodeMaterial();
		this._vMaterial.fragmentNode = blur( vTextureNode, vec2( 0, 1 ) );
		this._vMaterial.name = 'Gaussian_blur_vertical';
		this._vMaterial.needsUpdate = true;
		//
		const properties = builder.getNodeProperties( this );
		properties.hTextureNode = hTextureNode;
		properties.vTextureNode = vTextureNode;
		//
		return this._textureNode;
	}
	dispose() {
		this._horizontalRT.dispose();
		this._verticalRT.dispose();
		if ( this._hMaterial !== null ) {
			this._hMaterial.dispose();
			this._vMaterial.dispose();
			this._hMaterial = null;
			this._vMaterial = null;
		}
		super.dispose();
	}
	_getCoefficients( kernelRadius ) {
		const coefficients = [];
		const sigma = kernelRadius / 3;
		let sum = 1;
		coefficients.push( 1 );
		for ( let i = 1; i < kernelRadius; i ++ ) {
			const w = Math.exp( - 0.5 * i * i / ( sigma * sigma ) );
			coefficients.push( w );
			sum += 2 * w;
		}
		return coefficients.map( c => c / sum );
	}
	_canMergeTaps( texture ) {
		const isTexelStep = ( this.directionNode === null || this.directionNode === 1 ) && this.resolutionScale === 1;
		return isTexelStep && this.premultipliedAlpha === false && texture.magFilter === LinearFilter && texture.type !== FloatType;
	}
	_getTaps( coefficients, merge ) {
		const taps = [];
		for ( let i = 1; i < coefficients.length; i ++ ) {
			let offset = i;
			let weight = coefficients[ i ];
			if ( merge === true && i + 1 < coefficients.length ) {
				const next = coefficients[ ++ i ];
				weight += next;
				offset += next / weight;
			}
			taps.push( { offset, weight } );
		}
		return taps;
	}
	get resolution() {
		warnOnce( 'THREE.GaussianBlurNode: The "resolution" property has been renamed to "resolutionScale" and is now of type `number`.' ); // @deprecated r180
		return new Vector2( this.resolutionScale, this.resolutionScale );
	}
	set resolution( value ) {
		warnOnce( 'THREE.GaussianBlurNode: The "resolution" property has been renamed to "resolutionScale" and is now of type `number`.' ); // @deprecated r180
		this.resolutionScale = value.x;
	}
}
export default GaussianBlurNode;
export const gaussianBlur = ( node, directionNode, sigma, options = {} ) => new GaussianBlurNode( convertToTexture( node ), directionNode, sigma, options );
export function premultipliedGaussianBlur( node, directionNode, sigma ) {
	warnOnce( 'THREE.TSL: "premultipliedGaussianBlur()" is deprecated. Use "gaussianBlur()" with "premultipliedAlpha: true" option instead.' ); // @deprecated r180
	return gaussianBlur( node, directionNode, sigma, { premultipliedAlpha: true } );
}
