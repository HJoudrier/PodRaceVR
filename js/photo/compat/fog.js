// Remplace js/gfx/atmosphere/fog.js : la perspective aérienne de ce mode est dans js/photo/sky.js.
import * as THREE from 'three';
export const uAtm = { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, fogGLSL = '';
export const installFog = () => {}, setFogTheme = () => {}, setFogMedium = () => {};
