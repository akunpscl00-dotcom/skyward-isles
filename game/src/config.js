// Skyward Isles: every tuning number in one place, so the flight model, the world and the HUD
// agree on units. Distances are metres, speeds metres per second, angles radians, time seconds.

export const WORLD = {
  size: 9000,          // the square of sea the archipelago sits in
  grid: 220,           // terrain cells along one side
  seaLevel: 0,
  ceiling: 3200,       // thin air above this: the engine fades
  seed: 7,
};

export const AIRCRAFT = {
  name: 'Kestrel K-2',
  mass: 1100,
  maxThrust: 7600,         // newtons at full throttle, sea level
  dragCoef: 0.62,          // quadratic drag
  sideDrag: 2.6,           // how hard the airframe resists slipping sideways
  liftCoef: 0.235,         // lift per (m/s)^2 at the ideal angle of attack
  stallSpeed: 36,          // below this the wing gives up
  cruiseSpeed: 62,
  neverExceed: 118,
  pitchRate: 1.15,
  rollRate: 2.3,
  yawRate: 0.45,
  fuelCapacity: 100,       // litres
  fuelBurn: 0.24,          // litres per second at full throttle
  gearHeight: 1.55,        // wheels below the centre of mass
  maxG: 7.5,
};

export const LANDING = {
  maxSinkRate: 3.6,        // m/s down at touchdown for a clean landing
  hardSinkRate: 6.5,       // past this the gear breaks
  maxRoll: 0.26,
  maxTouchdownSpeed: 58,
  rollFriction: 0.14,
  brakeFriction: 0.62,
};

export const CAMERA = {
  chaseDistance: 13,
  chaseHeight: 3.2,
  stiffness: 4.5,
  fov: 62,
  cockpitFov: 72,
};

export const STEP = 1 / 120;      // fixed physics step
export const GRAVITY = 9.81;

export const PALETTE = {
  skyTop: 0x2f6fb3,
  skyHorizon: 0xf3c99a,
  fog: 0xbfd6e6,
  seaDeep: 0x14507a,
  seaShallow: 0x2fa3a8,
  sand: 0xe6d29a,
  grass: 0x6d9f47,
  forest: 0x3f6f35,
  rock: 0x8a7f72,
  snow: 0xf4f1ea,
  runway: 0x3a3c42,
  hudGreen: '#9cff8a',
  hudAmber: '#ffc861',
  hudRed: '#ff6a5a',
};
