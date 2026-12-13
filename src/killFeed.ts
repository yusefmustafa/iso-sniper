/**
 * How the kill feed puts it when the map kills you, by the sim's death cause (the eliminated
 * event's cause: a mover's kind, or the hazard). Short, and specific to what got you.
 */
export const ENV_DEATH: Record<string, string> = {
  farmer: 'got run over by a tractor', // Barn
  car: 'got run over', truck: 'got flattened by a semi', // Highway
  heli: 'got crushed by the chopper', // Highrise
  truss: 'got crushed by a lighting rig', // Concert
  bull: 'got flattened by The Bull', surge: 'got slammed by The Surge', // Wrestling Ring
  bag: 'got hit by flying luggage', // Airport
  eightball: 'got flattened by the 8-ball', ball: 'got flattened by a pool ball', cueball: 'got flattened by the cue ball', pocket: 'got knocked into a pocket', // 8 Ball
  laser: 'got fried by the laser', // Heist
  mutant: 'got mauled by the Experiment', pounce: 'got crushed by the Experiment', acid: "got melted by the Experiment's acid", // Experiment
  zombie: 'got eaten by a zombie', // Haunted Manor
  tornado: 'got swept up by the tornado', // Old West
};

/** The kill feed line for a death by the map (fallback for a cause with no line of its own). */
export const envDeathLine = (cause?: string) => ENV_DEATH[cause ?? ''] ?? 'died';
