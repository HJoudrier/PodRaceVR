// Fabrique : circuit classique (projection vue du dessus) ou circuit « spatial » (repère 3D complet).
import { Track } from '../track.js';
import { SpatialTrack } from './spatialTrack.js';

export const createTrack = (def) => (def.spatial ? new SpatialTrack(def) : new Track(def));
