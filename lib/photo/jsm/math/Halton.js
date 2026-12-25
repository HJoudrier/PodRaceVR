function halton( index, base ) {
	let fraction = 1;
	let result = 0;
	while ( index > 0 ) {
		fraction /= base;
		result += fraction * ( index % base );
		index = Math.floor( index / base );
	}
	return result;
}
function haltonSequence( baseX, baseY, length ) {
	return Array.from( { length }, ( _, index ) => [ halton( index + 1, baseX ), halton( index + 1, baseY ) ] );
}
export { halton, haltonSequence };
