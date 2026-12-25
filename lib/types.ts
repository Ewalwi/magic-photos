/** All boxes are normalised 0–1 relative to what the user sees in the viewfinder. */
export interface Box { x: number; y: number; width: number; height: number }

export interface Subject {
  label: string;
  bbox: Box;
  target_bbox: Box;
  composition: string;
  photography_tip: string;
  zoom_recommendation: number;
  confidence: number;
}

export interface SceneAnalysis {
  scene_description: string;
  subjects: Subject[];
  selected: number;
  source: 'ai' | 'device';
}
