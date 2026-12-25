import { add, float, Fn, If, luminance, max, struct, vec2, vec4, projectionDepth } from 'three/tsl';
export const clipAABB = Fn( ( [ currentColor, historyColor, minColor, maxColor ] ) => {
	const pClip = maxColor.rgb.add( minColor.rgb ).mul( 0.5 ).toConst();
	const eClip = maxColor.rgb.sub( minColor.rgb ).mul( 0.5 ).add( 1e-7 ).toConst();
	const vClip = historyColor.sub( vec4( pClip, currentColor.a ) ).toConst();
	const vUnit = vClip.xyz.div( eClip ).toConst();
	const absUnit = vUnit.abs().toConst();
	const maxUnit = max( absUnit.x, absUnit.y, absUnit.z ).toConst();
	return maxUnit.greaterThan( 1 ).select(
		vec4( pClip, currentColor.a ).add( vClip.div( maxUnit ) ),
		historyColor
	);
}, {
	currentColor: 'vec4',
	historyColor: 'vec4',
	minColor: 'vec4',
	maxColor: 'vec4',
	return: 'vec4'
} );
export const flickerReduction = Fn( ( [ currentColor, historyColor, currentWeight ] ) => {
	const compressedCurrent = currentColor.mul( float( 1 ).div( ( max( currentColor.r, currentColor.g, currentColor.b ).add( 1 ) ) ) ).toConst();
	const compressedHistory = historyColor.mul( float( 1 ).div( ( max( historyColor.r, historyColor.g, historyColor.b ).add( 1 ) ) ) ).toConst();
	const luminanceCurrent = luminance( compressedCurrent.rgb ).toConst();
	const luminanceHistory = luminance( compressedHistory.rgb ).toConst();
	const weightCurrent = currentWeight.div( luminanceCurrent.add( 1 ) ).toConst();
	const weightHistory = currentWeight.oneMinus().div( luminanceHistory.add( 1 ) ).toConst();
	return add( currentColor.mul( weightCurrent ), historyColor.mul( weightHistory ) ).div( max( weightCurrent.add( weightHistory ), 0.00001 ) );
} );
export const sampleCurrentDepth = Fn( ( [ depthNode, positionTexel, cameraNearFar ], builder ) => {
	const closestDepth = float( 2 ).toVar();
	const closestPositionTexel = vec2( 0 ).toVar();
	const farthestDepth = float( - 1 ).toVar();
	const maxTexel = vec2( depthNode.size() ).sub( 1 ).toConst();
	for ( let x = - 1; x <= 1; ++ x ) {
		for ( let y = - 1; y <= 1; ++ y ) {
			// clamped since a load can read outside the image at the viewport edges
			const neighbor = positionTexel.add( vec2( x, y ) ).clamp( vec2( 0 ), maxTexel ).toConst();
			let depth = depthNode.load( neighbor ).r;
			if ( builder.renderer.reversedDepthBuffer ) depth = depth.oneMinus();
			depth = projectionDepth( depth, cameraNearFar.x, cameraNearFar.y ).toConst();
			If( depth.lessThan( closestDepth ), () => {
				closestDepth.assign( depth );
				closestPositionTexel.assign( neighbor );
			} );
			If( depth.greaterThan( farthestDepth ), () => {
				farthestDepth.assign( depth );
			} );
		}
	}
	return currentDepthStruct( closestDepth, closestPositionTexel, farthestDepth );
} );
const currentDepthStruct = struct( {
	closestDepth: 'float',
	closestPositionTexel: 'vec2',
	farthestDepth: 'float'
} );
