// Shared numbers for the simulation. Units: metres, seconds.
export const PL = 80;            // pitch length (x)
export const PD = 48;            // pitch depth (y): 0 far touchline, 48 near touchline
export const GOAL_Y0 = 21;
export const GOAL_Y1 = 27;
export const GOAL_H = 2.3;
export const GOAL_DEPTH = 2.2;
export const MID_Y = PD / 2;
export const BOX_DEPTH = 12, BOX_Y0 = 12, BOX_Y1 = 36;

export const DT = 1 / 60;

export const PLAYER_R = 0.5;
export const SPEED = 6.0;
export const SPRINT = 8.0;
export const DRIBBLE_SPEED = 5.8;
export const ACCEL = 30;
export const STAMINA = 4;          // seconds of sprint from full energy
export const TIRED_LOW = 0.05, TIRED_OK = 0.25;
export const REGEN_JOG = 0.05, REGEN_WALK = 0.16; // energy per second
export const POKE_TIME = 0.25, SLIDE_TIME = 0.45;

export const GRAVITY = 9.81;
export const BALL_R = 0.11;
export const ROLL_DECEL = 1.6;     // m/s^2 constant rolling friction
export const ROLL_DAMP = 0.5;      // proportional damping per second on the ground
export const AIR_DRAG = 0.05;
export const BOUNCE = 0.5;

export const CONTROL_DIST = 0.8;
export const GK_REACH = 1.15;
export const DRIBBLE_OFFSET = 0.5;
export const CHARGE_TIME = 0.9;

export const SET_PIECE_AUTO = 5;   // seconds before a human set piece is taken automatically
export const CPU_SET_PIECE = 1.1;
export const GOAL_PAUSE = 3;
export const HALFTIME_PAUSE = 3;
export const GOLDEN_GOAL = 60;

// Formation in the frame where the team attacks +x (own goal at x = 0).
export const FORMATION = [
  { role: 'gk', x: 2.5, y: 24, num: 1 },
  { role: 'def', x: 15, y: 15, num: 4 },
  { role: 'def', x: 15, y: 33, num: 5 },
  { role: 'fwd', x: 30, y: 18, num: 9 },
  { role: 'fwd', x: 30, y: 30, num: 10 },
];

export const DIFFICULTY = {
  easy: { press: 0, slide: 0.1, speed: 0.82, react: 0.45, save: 0.5, shootRange: 24, aim: 2.2 },
  normal: { press: 1, slide: 0.3, speed: 0.93, react: 0.28, save: 0.6, shootRange: 28, aim: 1.4 },
  hard: { press: 2, slide: 0.5, speed: 1.0, react: 0.15, save: 0.72, shootRange: 30, aim: 0.8 },
  human: { press: 0, slide: 0, speed: 1.0, react: 0.2, save: 0.62, shootRange: 26, aim: 1.2 },
};
