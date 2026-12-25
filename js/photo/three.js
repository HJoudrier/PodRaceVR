// « three » vu par le jeu dans ce mode : la version WebGPU, plus les objets propres à WebGL que des modules réutilisés citent encore.
export * from 'three/webgpu';
export const UniformsUtils = { clone: (u) => ({ ...u }), merge: (l) => Object.assign({}, ...l) }, UniformsLib = { fog: {}, lights: {} }, ShaderChunk = {};
