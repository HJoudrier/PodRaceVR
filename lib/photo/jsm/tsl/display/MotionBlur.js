import { Fn, float, uv, Loop, int, vec4 } from 'three/tsl';
export const motionBlur = /*@__PURE__*/ Fn( ( [ inputNode, velocity, numSamples = int( 16 ) ] ) => {
	const sampleColor = ( uv ) => inputNode.sample( uv );
	const uvs = uv();
	const colorResult = vec4( 0 ).toVar();
	const fSamples = float( numSamples );
	// taps span [ -0.5, 0.5 ] * velocity, a single tap sits at the center
	const center = fSamples.sub( 1 ).mul( 0.5 );
	const spacing = fSamples.sub( 1 ).max( 1 );
	Loop( { start: int( 0 ), end: numSamples, type: 'int', condition: '<' }, ( { i } ) => {
		const offset = velocity.mul( float( i ).sub( center ).div( spacing ) );
		colorResult.addAssign( sampleColor( uvs.add( offset ) ) );
	} );
	colorResult.divAssign( fSamples );
	return colorResult;
} );
