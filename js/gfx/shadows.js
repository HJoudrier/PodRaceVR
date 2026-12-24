// Bouchon : interface des ombres dynamiques attendue par js/gfx/materials. Le lot PIPE fournit le vrai module (à garder lors de la fusion).
export const shadowUniforms = {};
export function shadowDefines() { return {}; }
export const shadowChunk = /* glsl */`
float dynShadow( vec3 P, vec3 N ) { return 1.0; }
float dynOcclusion( vec3 P, vec3 N ) { return 1.0; }
`;
