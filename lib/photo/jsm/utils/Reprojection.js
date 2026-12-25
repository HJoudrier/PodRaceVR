import { DepthTexture, RenderTarget } from 'three/webgpu';
import { getViewPosition, projectionDepth, texture, uniform, vec2, vec4, viewZToOrthographicDepth, viewZToPerspectiveDepth } from 'three/tsl';
class Reprojection {
	constructor( depthNode, velocityNode, camera ) {
		this.depthNode = depthNode;
		this.velocityNode = velocityNode;
		this.camera = camera;
		this._previousDepthRenderTarget = new RenderTarget( 1, 1, { depthBuffer: false, depthTexture: new DepthTexture(), count: 0 } );
		this._previousDepthRenderTarget.depthTexture.name = 'Reprojection / Previous Depth';
		this.previousDepthNode = texture( this._previousDepthRenderTarget.depthTexture );
		this.cameraWorldMatrix = uniform( camera.matrixWorld );
		this.cameraViewMatrix = uniform( camera.matrixWorldInverse );
		this.cameraProjectionMatrixInverse = uniform( camera.projectionMatrixInverse );
		this.previousCameraWorldMatrix = uniform( camera.matrixWorld.clone() );
		this.previousCameraViewMatrix = uniform( camera.matrixWorldInverse.clone() );
		this.previousCameraProjectionMatrix = uniform( camera.projectionMatrix.clone() );
		this.previousCameraProjectionMatrixInverse = uniform( camera.projectionMatrixInverse.clone() );
	}
	getHistoryUV( uvNode, texel ) {
		const velocity = this.velocityNode.load( texel );
		// convert the NDC offset to UV offset
		return uvNode.sub( velocity.xy.mul( vec2( 0.5, - 0.5 ) ) );
	}
	getPreviousDepth( uvNode, cameraNearFar ) {
		const depth = projectionDepth( this.previousDepthNode.sample( uvNode ).r, cameraNearFar.x, cameraNearFar.y );
		const positionView = getViewPosition( uvNode, depth, this.previousCameraProjectionMatrixInverse );
		const positionWorld = this.previousCameraWorldMatrix.mul( vec4( positionView, 1 ) ).xyz;
		const viewZ = this.cameraViewMatrix.mul( vec4( positionWorld, 1 ) ).z;
		return this.camera.isOrthographicCamera
			? viewZToOrthographicDepth( viewZ, cameraNearFar.x, cameraNearFar.y )
			: viewZToPerspectiveDepth( viewZ, cameraNearFar.x, cameraNearFar.y );
	}
	needsHistoryReset() {
		const depth = this.depthNode.value;
		const previousDepth = this.previousDepthNode.value;
		return previousDepth.image.width !== depth.image.width ||
			previousDepth.image.height !== depth.image.height ||
			previousDepth.format !== depth.format ||
			previousDepth.type !== depth.type;
	}
	update( renderer ) {
		const depth = this.depthNode.value;
		const previousDepth = this._previousDepthRenderTarget.depthTexture;
		const { width, height } = depth.image;
		if ( this.needsHistoryReset() ) {
			previousDepth.image.width = width;
			previousDepth.image.height = height;
			previousDepth.format = depth.format;
			previousDepth.type = depth.type;
			previousDepth.needsUpdate = true;
		}
		renderer.copyTextureToTexture( depth, previousDepth );
		this.previousCameraWorldMatrix.value.copy( this.camera.matrixWorld );
		this.previousCameraViewMatrix.value.copy( this.camera.matrixWorldInverse );
		this.previousCameraProjectionMatrix.value.copy( this.camera.projectionMatrix );
		this.previousCameraProjectionMatrixInverse.value.copy( this.camera.projectionMatrixInverse );
	}
	dispose() {
		this._previousDepthRenderTarget.dispose();
	}
}
export { Reprojection };
