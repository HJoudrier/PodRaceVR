import { Fn, If, clamp, cos, dot, float, log, max, normalize, orthonormalBasis, reflect, sin, sqrt, vec3 } from 'three/tsl';
export const ENV_RAY_LENGTH = 1e4;
export const ENV_RAY_LENGTH_THRESHOLD = 1e3;
// Bounded-VNDF sampler (Eto & Tokuyoshi 2023; spherical-cap form, Dupuy & Benyoub 2023)
const SampleGGXVNDF = Fn( ( [ V, ax, ay, r1, r2 ] ) => {
	// Warp the view direction to the hemisphere ("standard") configuration.
	const wiStd = normalize( vec3( ax.mul( V.x ), ay.mul( V.y ), V.z ) ).toVar();
	// Isotropic bound on the spherical cap (Eto & Tokuyoshi eq. 5). alpha ∈ [0,1] here,
	// so the sign term in `s` is always +1 and is dropped.
	const a = ax.min( ay ).toVar();
	const s = float( 1.0 ).add( V.xy.length() ).toVar();
	const a2 = a.mul( a ).toVar();
	const s2 = s.mul( s ).toVar();
	const k = a2.oneMinus().mul( s2 ).div( s2.add( a2.mul( V.z ).mul( V.z ) ) ).toVar();
	// Tighten the cap with the bound (upper hemisphere; N·V ≥ 0 in our usage).
	const b = wiStd.z.mul( k ).toVar();
	// Sample the (bounded) spherical cap.
	const phi = float( 6.283185307179586 ).mul( r1 ).toVar(); // 2*pi
	const z = r2.oneMinus().mul( float( 1.0 ).add( b ) ).sub( b ).toVar();
	const sinTheta = sqrt( max( float( 0.0 ), float( 1.0 ).sub( z.mul( z ) ) ) ).toVar();
	const c = vec3( sinTheta.mul( cos( phi ) ), sinTheta.mul( sin( phi ) ), z ).toVar();
	// Microfacet normal in the standard config, then warp back to the ellipsoid (unstretch).
	const wmStd = c.add( wiStd ).toVar();
	const Ne = normalize( vec3(
		ax.mul( wmStd.x ),
		ay.mul( wmStd.y ),
		max( float( 0.0 ), wmStd.z )
	) ).toVar();
	return Ne;
}, {
	V: 'vec3',
	ax: 'float',
	ay: 'float',
	r1: 'float',
	r2: 'float',
	return: 'vec3'
} );
export const getSpecularDominantFactor = Fn( ( [ NoV, roughness ] ) => {
	const a = float( 0.298475 ).mul(
		log( float( 39.4115 ).sub( float( 39.0029 ).mul( roughness ) ) )
	);
	const f = float( 1.0 ).sub( NoV ).pow( 10.8649 )
		.mul( float( 1.0 ).sub( a ) )
		.add( a );
	return clamp( f );
}, { NoV: 'float', roughness: 'float', return: 'float' } );
export const ggxReflectionSample = Fn( ( [ N, V, roughness, Xi ] ) => {
	// GGX alpha (use r^2, clamp to avoid degenerate)
	const a = roughness.mul( roughness ).max( 0.001 ).toVar();
	// TBN from view-space normal
	const TBN = orthonormalBasis( N ).toConst();
	const T = TBN[ 0 ];
	const B = TBN[ 1 ];
	// transform V to LOCAL frame (N = +Z)
	const Vlocal = vec3( dot( T, V ), dot( B, V ), dot( N, V ) ).toVar();
	// VNDF sample **in local frame**
	const Hlocal = SampleGGXVNDF( Vlocal, a, a, Xi.x, Xi.y ).toVar();
	If( Hlocal.z.lessThan( 0 ), () => {
		Hlocal.assign( Hlocal.negate() );
	} );
	// transform H back to VIEW space and reflect V around it
	const h = normalize( T.mul( Hlocal.x ).add( B.mul( Hlocal.y ) ).add( N.mul( Hlocal.z ) ) );
	return reflect( V.negate(), h ).normalize();
} );
