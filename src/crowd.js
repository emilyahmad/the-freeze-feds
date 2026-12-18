import * as THREE from 'three';
import { resetProfileDeck } from './ui.js';
import { makePerson, randomLook, ceoLook, assistantLook, describe, pose, encase, resetFaceDeck, CEO_TYPES, HIGHLIGHT, THROW_RELEASE } from './characters.js';

export const NORMALS = 20;
const WALK_SPEED = 0.75, SPEED_WALKER = 1.45, PACE_SPEED = 0.42, LEAD_SPEED = 0.6, SLOW_SPEED = 0.32, LOITER_SPEED = 0.5;
const STEP_RATE = [1.5, 5.5];          // walk-cycle speed (rad/s) = a + b × speed, so steps match the ground speed
// collisions: everyone is a solid circle on the ground (frozen bosses are bigger, immovable ice blocks)
const RADIUS = 0.27, ICE_RADIUS = 0.5;
const LOOK_AHEAD = 1.1;                // how far ahead walkers start stepping around people
const BUMP_TIME = 0.45, BUMP_LEAN = 0.22, BUMP_MIN = 0.03;   // lean-away wobble when bumped (MIN: push depth in m)
// flinch (cower behind the arms, head ducked away) as the snowball's coming: BRACE_HOLD s without a brace() refresh and it
// relaxes; bystanders within FLINCH_NEAR m of the target flinch too, weaker with distance and a beat late
const FLINCH_IN = 14, FLINCH_OUT = 5, BRACE_HOLD = 0.3, FLINCH_NEAR = 3, FLINCH_NEAR_AMT = 0.8;
const STUCK_TIME = 1.1;                // blocked this long → pick somewhere else to go
// a random spot NEAR_MIN..NEAR_MAX m away (NEAR_CHANCE), otherwise anywhere (pacing, assistants, after a chat or drop)
const NEAR_CHANCE = 0.35, NEAR_MIN = 2.5, NEAR_MAX = 6;
// errands: people go somewhere on purpose. CORNERS (image px) are where the four crosswalks meet, in order round the
// intersection, so consecutive ones are joined by a crosswalk; trips between corners follow them. SPOTS are places to
// head for (WEIGHT: how popular), where they stop and do something: `face` is the way they turn (world heading: 0 toward
// the camera, π up the street, ∓π/2 left / right) and `phone` the chance they get their phone out
const CORNERS = [[330, 455], [1340, 455], [1400, 700], [280, 700]];
const SPOTS = [
  { at: [480, 418], face: -2.4, phone: 0.5, weight: 3 },          // cable car stop
  { at: [836, 412], face: Math.PI, phone: 0.15, weight: 1 },      // the bridge view
  { at: [280, 430], face: Math.PI / 2, phone: 0.4, weight: 2 },   // California St corner, waiting to cross
  { at: [1390, 430], face: -Math.PI / 2, phone: 0.4, weight: 2 }, // Powell corner, under the signal
  { at: [90, 455], face: -Math.PI / 2, phone: 0.2, weight: 2 },   // the left-hand doorsteps
  { at: [1600, 455], face: Math.PI / 2, phone: 0.2, weight: 2 },  // the right-hand doorsteps
  { at: [170, 690], face: 0.9, phone: 0.8, weight: 3 },           // near corners: checking directions
  { at: [1510, 690], face: -0.9, phone: 0.8, weight: 3 },
  { at: [620, 640], face: 0.3, phone: 0.5, weight: 2 },           // meeting points out front
  { at: [1080, 640], face: -0.3, phone: 0.5, weight: 2 },
];
const SPOT_JITTER = 0.8, LANE = 0.6;   // m: nobody stands on exactly the same spot, or walks in single file
const DIRECT = 4;                      // closer than this (m), just walk straight there
// no about-turns mid-walk: someone still walking picks mostly places ahead of them (BEHIND × the weight otherwise),
// routes drop corners that would mean doubling back, corners count as passed from PASS m away, and steering
// around others swerves at most AVOID_MAX (sideways : forward)
const BEHIND = 0.03, PASS = 0.9, AVOID_MAX = 0.8;
const AWAY_CHANCE = 0.12, AWAY_TIME = [1, 4];   // a trip can lead off the photo (not bosses); back after AWAY_TIME s
// mingling (like Miis in the Mii Channel / Plaza): wanderers walk up to someone nearby and form a little chat
// circle of up to CHAT_MAX, take turns talking (hand gestures), nod, sometimes laugh, then wave and part ways.
// People passing close by sometimes wave at each other. Bosses don't mingle, so their tells stay readable.
const CHAT_RADIUS = 3.2;               // how far they'll go to join someone (m)
const CHAT_MAX = 3;
const CHAT_TIME = [4, 8];              // how long a conversation lasts once everyone has arrived (s)
const CHAT_LIMIT = 14;                 // hard cap including gathering, so a circle can't stall (s)
const CHAT_CHANCE = 0.5;               // when ready to mingle, chance they actually go and chat
const SOCIAL_CD = [12, 24];            // after a chat, how long before they look for another one (s)
const TURN_TIME = [1.4, 3.2];          // each speaking turn (s)
const LAUGH_CHANCE = 0.3, NOD_CHANCE = 0.55;   // per speaking turn, for the listeners
// ID check: the clicked person walks up to this spot near the camera (world metres; the camera is at the
// origin looking down −z) and faces it; INSPECT_SPEED is a brisk "yes officer?" walk
const INSPECT_SPOT = new THREE.Vector3(0.9, 0, -2.2), INSPECT_SPEED = 2.6;
// released people walk RELEASE_SPEEDUP× faster for RELEASE_HURRY s, so they clear the front of the street quickly
const RELEASE_SPEEDUP = 2.5, RELEASE_HURRY = 2.2;
// released people stay marked (design-references/released-mii-outline.png): washed green, with a mint outline
const RELEASED_TINT = new THREE.Color('#3f8a5e'), RELEASED_TINT_AMT = 0.5, RELEASED_OUTLINE = 0x6fd1b6;
// send-off: a frozen boss's ice block slides away down the street, spinning gently, and fades out over the
// second half of the trip; then it's taken out of the scene
const SENDOFF_TIME = 6, SENDOFF_DIST = 30, SENDOFF_SPIN = 0.7, FADE_FROM = 0.45;
// entrance: at the start of a round everyone walks in from just past the left or right edge of the photo
// (ENTER_MARGIN m out, at a random depth), staggered by up to ENTER_SPREAD s, a little brisker than usual
const ENTER_MARGIN = [0.6, 2.5], ENTER_SPREAD = 4, ENTER_SPEEDUP = 1.3;
// exit: when a round ends everyone still walking around heads briskly off the nearer side of the photo
// (EXIT_MARGIN m past the edge), setting off within EXIT_SPREAD s of each other, and is removed once there
const EXIT_SPEED = 2.2, EXIT_MARGIN = 1.5, EXIT_SPREAD = 0.6, EXIT_GIVEUP = 12;   // GIVEUP: removed after this long regardless (s)
// finale: when time runs out, the bosses who got away don't leave: they hurry (LINE_SPEED) to a line across the far
// crosswalk (centred on image pixel LINE_X, LINE_Y; LINE_GAP m apart), face the camera and throw snowballs at the
// screen (throwSnowball: THROW_TIME s each, the ball leaves the hand at THROW_RELEASE, then a smug laugh).
// LINE_GIVEUP: anyone not there after this long stops where they are, so the line can't stall.
const LINE_X = 836, LINE_Y = 425, LINE_GAP = 1.05, LINE_SPEED = 2.4, LINE_GIVEUP = 9;
const THROW_TIME = 1.05, THROW_WIND = 0.12, THROW_TWIST = 0.35;   // WIND: lean back on the windup (rad), TWIST: shoulder turn
// hover: like Find Mii (design-references/hover-on-mii.png), the person under the cursor gets a big head (scaled
// HOVER_HEAD× from the neck, eased at HOVER_HEAD_RATE /s) and turns it to look at the camera (up to HOVER_NECK rad
// off their heading, eased at HOVER_TURN_RATE /s) while they keep walking; their hitbox grows HOVER_HIT× taller
// with the head so the cursor stays on them
const HOVER_HEAD = 1.45, HOVER_HEAD_RATE = 16, HOVER_HIT = 1.12, HOVER_NECK = 1.5, HOVER_TURN_RATE = 9;
// carrying (like grabbing a Mii in the Mii Channel / Plaza, design-references/dragging-by-head.jpg): the player drags
// someone by the head (grab / carryTo / drop); they're lifted at least CARRY_LIFT m off the ground (up to
// CARRY_LIFT_MAX when the cursor goes up; eased at LIFT_RATE /s), stay at the depth they were picked up at (only
// sideways and up/down, never toward or away from the camera), follow the cursor (CARRY_EASE /s) and dangle from the head like a pendulum that swings back as they're moved
// (SWING_K rad per m/s, capped at SWING_MAX; SWING_W stiffness, SWING_D damping), kicking their legs (KICK_RATE rad/s,
// KICK_AMP) and waving; let go and they fall (DROP_G m/s²), wobble on landing and carry on from there
export const CARRY_LIFT = 0.3, CARRY_LIFT_MAX = 1.4;
const LIFT_RATE = 10, CARRY_EASE = 16, SWING_K = 0.16, SWING_MAX = 0.75, SWING_W = 45, SWING_D = 4.5;
const KICK_RATE = 12, KICK_AMP = 0.6, DROP_G = 9.8;
const GREET_DIST = 1.7, GREET_CHANCE = 0.5, GREET_CD = [6, 12];   // waving at passers-by

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const _hang = new THREE.Vector3();
const angleLerp = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * Math.min(1, t); };

export class Crowd {
  constructor(scene, area) {
    this.scene = scene; this.area = area; this.agents = []; this.hitboxes = []; this.groups = []; this.retired = []; this.time = 0; this.hovered = null;
    this.ceoCount = CEO_TYPES.length;   // the street starts empty: reset() (at the start of a round) brings everyone in
  }

  reset() {
    for (const a of this.agents) this.scene.remove(a.person);
    this.agents = []; this.hitboxes = []; this.groups = []; this.retired = []; this.hovered = null; this.lineup = null; resetFaceDeck();
    if (this.carryShadow) this.carryShadow.visible = false; resetProfileDeck();
    for (let i = 0; i < NORMALS; i++) this.spawn(randomLook(), 'wander', false, true);
    for (const type of CEO_TYPES) {
      const ceo = this.spawn(ceoLook(type), type.behavior, true, true);
      if (type.behavior === 'lead') {          // two assistants flank the CEO
        for (const side of [-1, 1]) {
          const f = this.spawn(assistantLook(), 'follow', false);
          f.leader = ceo; f.offset = new THREE.Vector3(side * 0.75, 0, -0.45);
          f.person.position.copy(ceo.person.position).add(f.offset);
          if (ceo.entering) f.entering = true; else this.area.clamp(f.person.position);
        }
      }
    }
    this.ceoCount = CEO_TYPES.length;
    this.total = this.agents.length;
  }

  /** Round over: everyone not frozen (or in `keep`) walks quickly off the nearer side of the photo and is then removed. */
  exit(keep = []) {
    for (const a of this.agents) {
      if (a.carried) this.drop(a);
      if (a.frozen || keep.includes(a)) continue;
      if (a.group) this.leaveChat(a, false);
      a.inspect = null; a.onPresent = null; a.returning = false; a.entering = false; a.hurryT = 0;
      a.pause = 0; a.pitchT = 0; a.stuckT = 0;
      const p = a.person.position;
      a.leaving = true; a.exitDelay = rand(0, EXIT_SPREAD);
      a.target = this.area.offscreen(p, p.x < 0 ? -1 : 1, EXIT_MARGIN);
      const i = this.hitboxes.indexOf(a.person.userData.hitbox); if (i >= 0) this.hitboxes.splice(i, 1);
    }
  }

  /** Time's up: the bosses who got away line up across the far crosswalk facing the camera; onLined() once they're all there. */
  lineUp(bosses, onLined) {
    const c = this.area.at(LINE_X, LINE_Y), n = bosses.length;
    const order = [...bosses].sort((a, b) => a.person.position.x - b.person.position.x);   // keep left-to-right order: nobody crosses
    order.forEach((a, i) => {
      if (a.carried) this.drop(a);
      if (a.group) this.leaveChat(a, false);
      Object.assign(a, { inspect: null, onPresent: null, returning: false, entering: false, hurryT: 0, pause: 0, pitchT: 0, stuckT: 0, lookAt: null });
      a.finale = 'walk'; a.lineT = 0; a.throwT = null;
      a.target = new THREE.Vector3(c.x + (i - (n - 1) / 2) * LINE_GAP, 0, c.z);
      const h = this.hitboxes.indexOf(a.person.userData.hitbox); if (h >= 0) this.hitboxes.splice(h, 1);
    });
    this.lineup = { members: order, onLined };
  }

  finaleStep(a, dt) {
    const p = a.person.position;
    if (a.finale === 'walk') {
      a.lineT += dt;
      if (this.move(a, LINE_SPEED, dt) || a.lineT > LINE_GIVEUP || (a.stuckT > STUCK_TIME && p.distanceTo(a.target) < 0.8)) a.finale = 'stand';
      return;
    }
    a.speedNow = 0;
    a.heading = angleLerp(a.heading, Math.atan2(-p.x, -p.z), dt * 6);        // face the camera (at the origin)
    this.throwStep(a, dt);
  }

  /** Advance a snowball throw at the camera (throwSnowball), if one is under way. */
  throwStep(a, dt) {
    if (a.throwT == null) { a.fx.throw = -1; return; }
    const was = a.throwT; a.throwT += dt;
    if (was < THROW_RELEASE * THROW_TIME && a.throwT >= THROW_RELEASE * THROW_TIME) {   // let go
      a.person.userData.snowball.visible = false;
      const cb = a.onRelease; a.onRelease = null; cb?.(a);
    }
    if (a.throwT >= THROW_TIME) { a.throwT = null; a.fx.throw = -1; a.laughT = rand(0.9, 1.4); return; }   // ha!
    a.fx.throw = a.throwT / THROW_TIME;
  }

  /** Someone facing the camera (lined up at the end, or an innocent up for an ID check who just got hit) throws a
   *  snowball at the screen; onRelease(a) fires as it leaves their hand. */
  throwSnowball(a, onRelease) {
    if (!a.finale && a.inspect !== 'present') return;
    a.throwT = 0; a.onRelease = onRelease; a.laughT = 0; a.flinchT = 0; a.braceK = 0;
    a.person.userData.snowball.visible = true;
  }

  exitStep(a, dt) {
    if (a.exitDelay > 0) { a.exitDelay -= dt; a.speedNow = 0; return; }
    if (this.move(a, EXIT_SPEED, dt) || (a.exitT = (a.exitT || 0) + dt) > EXIT_GIVEUP) a.left = true;
  }

  /** Add someone. With `enter` they start off the side of the photo and walk in (see enterStep). */
  spawn(look, behavior, isCEO, enter = false) {
    const person = makePerson(look);
    person.position.copy(this.area.randomPoint());
    const a = {
      person, behavior, isCEO, info: describe(look), name: look.name || null, target: null,
      heading: rand(-Math.PI, Math.PI), phase: Math.random() * 10, amp: 0, pause: 0, frozen: false,
      pitchT: 0, pitchCd: rand(1, 4), shakeT: 0, mode: 'walk',
      bumpT: 0, bumpX: 0, bumpZ: 0, stuckT: 0, side: Math.random() < 0.5 ? -1 : 1,
      // social state: chat group, timers for waves / nods / laughs / looking at someone, and the pose overlay
      group: null, inPlace: false, chatWait: 0, socialCd: rand(1, 8), greetCd: rand(0, 4),
      waveT: 0, nodT: 0, laughT: 0, braceK: 0, braceAt: -9, flinchT: 0, flinchAmt: 0, flinchDelay: 0, lookAt: null, lookT: 0, idleLookT: rand(1, 4), idleYaw: 0,
      fx: { talk: 0, wave: 0, nod: 0, laugh: 0, flinch: 0, yaw: 0, hand: Math.random() < 0.5 ? -1 : 1, seed: Math.random() * 10 },
    };
    a.target = this.pickTarget(a);
    if (enter) {                               // walk in from the nearer-ish side, to a spot inside the street
      const side = Math.random() < 0.5 ? -1 : 1;
      person.position.copy(this.area.offscreen(person.position, side, rand(...ENTER_MARGIN)));
      a.entering = true; a.enterDelay = rand(0, ENTER_SPREAD); a.target = this.area.randomPoint();
      a.heading = side < 0 ? Math.PI / 2 : -Math.PI / 2;                     // facing into the street
      if (behavior !== 'pace' && behavior !== 'follow') this.plan(a, true, false);
    } else this.startBehavior(a);
    person.userData.hitbox.userData.agent = a;
    person.rotation.y = a.heading;
    this.scene.add(person); this.agents.push(a); this.hitboxes.push(person.userData.hitbox);
    return a;
  }

  /** Behaviour setup once someone is on the street. */
  startBehavior(a) {
    if (a.behavior === 'pace') {               // pace back and forth between two spots a few metres apart
      a.paceA = a.person.position.clone(); a.paceB = this.area.randomNear(a.paceA, 2, 3.2);
      a.target = a.paceB;
    }
  }

  /** Walking onto the street: wait out the stagger, then head for the first spot; done once well inside. */
  enterStep(a, dt) {
    if (a.enterDelay > 0) { a.enterDelay -= dt; a.speedNow = 0; return; }
    const speed = (a.behavior === 'speed' ? SPEED_WALKER : (a.walkSpeed ??= rand(0.85, 1.25) * WALK_SPEED)) * ENTER_SPEEDUP;
    if (a.path?.length && a.person.position.distanceTo(a.target) < PASS) a.target = a.path.shift();
    if (this.move(a, speed, dt)) {
      if (a.path?.length) a.target = a.path.shift(); else this.plan(a, true, false);
    }
  }

  /** A new place to walk to: usually somewhere close by in a random direction, sometimes anywhere. */
  pickTarget(a) {
    const p = a.person.position;
    return Math.random() < NEAR_CHANCE ? this.area.randomNear(p, NEAR_MIN, NEAR_MAX) : this.area.randomPoint();
  }

  /** Somewhere else nearby (when blocked). */
  nextWaypoint(a) { a.target = this.pickTarget(a); }

  /** Start a new errand: a.target is the next point to walk to, a.path the ones after it, a.spot what's at the end. */
  plan(a, moving = a.speedNow > 0.1, mayLeave = true) {
    const p = a.person.position;
    a.lane ??= new THREE.Vector3(rand(-LANE, LANE), 0, rand(-LANE, LANE));
    // (someone on the move only leaves off the side they're already heading toward)
    if (mayLeave && a.behavior === 'wander' && !a.isCEO && !a.released && Math.random() < AWAY_CHANCE && (!moving || Math.sin(a.heading) * p.x > 0)) {   // off somewhere out of sight
      const side = p.x < 0 ? -1 : 1;
      a.away = 'out'; a.spot = null; a.path = [];
      a.target = this.area.offscreen(p, side, rand(...ENTER_MARGIN));
      return;
    }
    const options = SPOTS.filter((s) => s !== a.lastSpot).map((spot) => {
      const end = this.area.at(...spot.at), first = this.route(p, end)[0] ?? end;
      const ahead = (first.x - p.x) * Math.sin(a.heading) + (first.z - p.z) * Math.cos(a.heading) > 0;
      return { spot, end, weight: spot.weight * (moving && !ahead ? BEHIND : 1) };
    });
    let roll = Math.random() * options.reduce((t, o) => t + o.weight, 0);
    const { spot, end } = options.find((o) => (roll -= o.weight) <= 0) ?? options[0];
    end.x += rand(-SPOT_JITTER, SPOT_JITTER); end.z += rand(-SPOT_JITTER, SPOT_JITTER);
    this.area.clamp(end);
    const path = this.route(p, end, a.lane);
    path.push(end);
    a.spot = a.lastSpot = spot; a.target = path.shift(); a.path = path;
  }

  /** The crosswalk corners to pass on the way from `from` to `to`, the short way round the intersection. */
  route(from, to, lane) {
    if (from.distanceTo(to) < DIRECT) return [];
    const corners = CORNERS.map((c) => { const q = this.area.at(...c); return lane ? this.area.clamp(q.add(lane)) : q; }), n = corners.length;
    const nearest = (p) => corners.reduce((best, c, i) => (c.distanceTo(p) < corners[best].distanceTo(p) ? i : best), 0);
    let i = nearest(from);
    const last = nearest(to), step = (last - i + n) % n === n - 1 ? -1 : 1, path = [corners[i].clone()];
    while (i !== last) { i = (i + step + n) % n; path.push(corners[i].clone()); }
    // never double back: drop a corner at either end if going by it means turning more than a right angle
    const reverses = (a, b, c) => (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z) < 0;
    while (path.length && reverses(from, path[0], path[1] ?? to)) path.shift();
    while (path.length && reverses(path[path.length - 2] ?? from, path[path.length - 1], to)) path.pop();
    return path;
  }


  /** Move toward a.target, stepping around people ahead; returns true on arrival. */
  move(a, speed, dt) {
    const p = a.person.position, dx = a.target.x - p.x, dz = a.target.z - p.z, dist = Math.hypot(dx, dz);
    if (dist < 0.08) { a.speedNow = 0; return true; }
    let ux = dx / dist, uz = dz / dist;
    // how squarely they face it: just gone past something close counts as there (no turning back for the last step)
    const facing = ux * Math.sin(a.heading) + uz * Math.cos(a.heading);
    if (dist < PASS * 0.7 && facing < 0 && a.speedNow > 0.1) { a.speedNow = 0; return true; }
    const [sx, sz] = this.avoid(a, ux, uz, dist);
    const k = Math.min(1, AVOID_MAX / (Math.hypot(sx, sz) || 1));
    ux += sx * k; uz += sz * k; const n = Math.hypot(ux, uz) || 1; ux /= n; uz /= n;
    if (a.hurryT > 0) speed *= RELEASE_SPEEDUP;
    speed *= Math.max(0.1, Math.min(1, facing + 0.3));   // setting off the other way: turn round first, then walk
    const step = Math.min(dist, speed * dt);
    p.x += ux * step; p.z += uz * step;
    a.speedNow = step / dt;
    a.heading = angleLerp(a.heading, Math.atan2(ux, uz), dt * 8);
    return false;
  }

  /** Sideways steer away from people in front of a walker heading (ux, uz). */
  avoid(a, ux, uz, dist) {
    const p = a.person.position; let sx = 0, sz = 0;
    for (const o of this.agents) {
      if (o === a || o === a.leader || o.leader === a || o.carried) continue;
      const rx = o.person.position.x - p.x, rz = o.person.position.z - p.z, d = Math.hypot(rx, rz);
      if (d < 1e-4 || d > LOOK_AHEAD || d > dist + RADIUS * 2) continue;      // ignore people beyond the target
      const ahead = (rx * ux + rz * uz) / d;
      if (ahead < 0.2) continue;
      const lat = rx * -uz + rz * ux;                                            // + means they're on our left
      const away = Math.abs(lat) < 0.05 ? a.side : -Math.sign(lat);
      const w = ahead * (1 - d / LOOK_AHEAD) * (o.frozen ? 2.2 : 1.4);
      sx += -uz * away * w; sz += ux * away * w;
    }
    return [sx, sz];
  }

  /** Push overlapping people apart. Standing people are heavier than walkers; ice blocks don't move. */
  collide() {
    const A = this.agents, n = A.length;
    for (const a of A) a.onIce = false;
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < n; i++) {
        const a = A[i], pa = a.person.position, ra = a.frozen ? ICE_RADIUS : RADIUS;
        if (a.carried) continue;                                               // up in the air: nobody to bump into
        for (let j = i + 1; j < n; j++) {
          const b = A[j], pb = b.person.position, rb = b.frozen ? ICE_RADIUS : RADIUS;
          if (b.carried) continue;
          let dx = pb.x - pa.x, dz = pb.z - pa.z, d = Math.hypot(dx, dz);
          const overlap = ra + rb - d;
          if (overlap <= 0 || (a.frozen && b.frozen)) continue;
          if (d < 1e-4) { dx = Math.random() - 0.5; dz = Math.random() - 0.5; d = Math.hypot(dx, dz); }
          dx /= d; dz /= d;
          const ia = a.frozen ? 0 : (a.speedNow ? 1 : 0.4), ib = b.frozen ? 0 : (b.speedNow ? 1 : 0.4);   // inverse mass
          const ka = overlap * ia / (ia + ib), kb = overlap * ib / (ia + ib);
          pa.x -= dx * ka; pa.z -= dz * ka; pb.x += dx * kb; pb.z += dz * kb;
          if (a.frozen) b.onIce = true; if (b.frozen) a.onIce = true;
          if (iter === 0) { this.bump(a, -dx, -dz, ka); this.bump(b, dx, dz, kb); }
        }
      }
      // pushes can't shove people off the walk area, except off an ice block (clamping them back into the
      // ice would pin them there for good; they walk back in by themselves)
      for (const a of A) if (!a.frozen && !a.carried && !a.onIce && !a.inspect && !a.returning && !a.entering && !a.leaving && !a.away) this.area.clamp(a.person.position);
    }
  }

  /** Start a lean-away wobble for a push of `depth` metres in world direction (dx, dz). */
  bump(a, dx, dz, depth) {
    if (a.frozen || depth < BUMP_MIN || a.bumpT > BUMP_TIME * 0.5) return;
    a.bumpT = BUMP_TIME; a.bumpX = dx; a.bumpZ = dz;
    a.bumpAmt = Math.min(1, depth / 0.06);
  }

  // walk the errand; at the end of it, stop with chance `chanceToStop` for [lo, hi] s, then plan the next
  wander(a, dt, speed, pauses, chanceToStop = 0.8, [lo, hi] = [1.5, 4]) {
    if (a.behavior === 'wander' && !a.away && (a.socialCd -= dt) <= 0 && this.seekChat(a)) return;
    if (a.pause > 0) {                                        // arrived: turn to what they came for
      a.pause -= dt; a.speedNow = 0;
      if (a.spot) a.heading = angleLerp(a.heading, a.spot.face, dt * 3);
      if (a.onPhone) a.mode = 'phone';
      return;
    }
    if (a.away === 'gone') { a.away = 'back'; this.plan(a); return; }
    if (!a.path) this.plan(a);
    if (a.stuckT > STUCK_TIME) {                              // blocked: skip a corner that's close, or step around
      a.stuckT = 0;
      if (a.path.length && a.person.position.distanceTo(a.target) < 1.5) a.target = a.path.shift();
      else {                                                  // step round on one side, still going forward
        const q = a.person.position, fx = Math.sin(a.heading), fz = Math.cos(a.heading);
        a.side = -a.side; a.path.unshift(a.target);
        a.target = this.area.clamp(new THREE.Vector3(q.x + fx * 0.6 - fz * a.side, 0, q.z + fz * 0.6 + fx * a.side));
      }
    }
    const passed = a.path.length && a.person.position.distanceTo(a.target) < PASS;
    if (!passed && !this.move(a, speed, dt)) {
      if (a.away === 'back' && this.area.contains(a.person.position, 0.3)) a.away = null;
      return;
    }
    if (a.path.length) { a.target = a.path.shift(); return; }
    if (a.away === 'out') { a.away = 'gone'; a.pause = rand(...AWAY_TIME); a.onPhone = false; a.spot = null; return; }
    a.away = null; a.path = null;
    // always a stop, however short, so heading back the way they came reads as a decision, not a glitch
    const linger = pauses && Math.random() < chanceToStop;
    a.pause = linger ? rand(lo, hi) : rand(0.5, 1.1); a.onPhone = linger && !!a.spot && Math.random() < a.spot.phone;
  }

  // ---- mingling ----

  /** Look for someone nearby to chat with (or a chat circle with room) and join them. */
  seekChat(a) {
    const p = a.person.position;
    let best = null, bd = CHAT_RADIUS;
    for (const o of this.agents) {
      if (o === a || o.behavior !== 'wander' || o.away || o.frozen || o.inspect || o.entering || o.leaving || o.carried) continue;
      if (o.group ? (o.group.members.length >= CHAT_MAX || o.group.t < 2) : o.socialCd > 2) continue;
      const d = o.person.position.distanceTo(p);
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) { a.socialCd = rand(1, 3); return false; }         // nobody around: try again soon
    if (Math.random() > CHAT_CHANCE) { a.socialCd = rand(4, 8); return false; }   // not in the mood
    let g = best.group;
    if (!g) {
      const center = this.area.clamp(p.clone().lerp(best.person.position, 0.5));
      g = { members: [best], center, t: rand(...CHAT_TIME), age: 0, speaker: null, speakT: rand(0.6, 1.2) };
      this.groups.push(g); this.enterChat(best, g);
    }
    g.members.push(a); this.enterChat(a, g);
    this.layoutGroup(g);
    return true;
  }

  enterChat(a, g) { a.group = g; a.inPlace = false; a.chatWait = 0; a.pause = 0; a.away = null; }

  /** Spread the members evenly around the centre, keeping their current order so nobody crosses over. */
  layoutGroup(g) {
    const n = g.members.length, r = n === 2 ? 0.55 : 0.68, c = g.center;
    const ang = (m) => Math.atan2(m.person.position.x - c.x, m.person.position.z - c.z);
    const sorted = [...g.members].sort((x, y) => ang(x) - ang(y)), base = ang(sorted[0]);
    sorted.forEach((m, i) => {
      const t = base + i * Math.PI * 2 / n;
      m.slot = this.area.clamp(new THREE.Vector3(c.x + Math.sin(t) * r, 0, c.z + Math.cos(t) * r));
    });
  }

  /** Leave a chat circle (waving goodbye) and head off somewhere. */
  leaveChat(a, wave = true) {
    const g = a.group; if (!g) return;
    g.members.splice(g.members.indexOf(a), 1);
    a.group = null; a.inPlace = false; a.lookAt = null; a.socialCd = rand(...SOCIAL_CD); a.path = null;
    a.target = this.area.randomNear(a.person.position, NEAR_MIN, NEAR_MAX);
    if (wave) a.waveT = rand(0.7, 1.0);
    if (g.speaker === a) g.speaker = null;
    if (g.members.length < 2) {                                   // last one left: the circle is over
      for (const m of [...g.members]) this.leaveChat(m, wave);
      const i = this.groups.indexOf(g); if (i >= 0) this.groups.splice(i, 1);
    }
    else this.layoutGroup(g);
  }

  /** One member of a chat circle: walk to their spot, then face the middle and listen / talk. */
  chat(a, dt) {
    const g = a.group, p = a.person.position;
    if (!a.inPlace) {
      a.target = a.slot;
      if (this.move(a, (a.walkSpeed || WALK_SPEED) * 0.9, dt)) { a.inPlace = true; a.waveT = rand(0.6, 0.9); }   // "hi!"
      else if ((a.chatWait += dt) > 7 || a.stuckT > STUCK_TIME * 2) { a.stuckT = 0; this.leaveChat(a, false); }   // couldn't get there
      return;
    }
    a.speedNow = 0;
    a.heading = angleLerp(a.heading, Math.atan2(g.center.x - p.x, g.center.z - p.z), dt * 5);
    if (p.distanceTo(a.slot) > 0.35) a.inPlace = false;                      // got shoved out of place
    // look at whoever is talking; the talker looks around at their listeners
    if (g.speaker && g.speaker !== a) a.lookAt = g.speaker;
    else if (g.speaker === a && (!a.lookAt || a.lookAt.group !== g || Math.random() < dt * 0.6)) a.lookAt = pick(g.members.filter((m) => m !== a)) || null;
  }

  /** Once per frame per circle: run the clock, pass the turn around, trigger nods and laughs. */
  updateGroups(dt) {
    for (const g of [...this.groups]) {
      if (!this.groups.includes(g)) continue;
      if ((g.age += dt) > CHAT_LIMIT) { for (const m of [...g.members]) this.leaveChat(m, true); continue; }
      if (!g.members.every((m) => m.inPlace)) continue;                         // still gathering
      if ((g.t -= dt) <= 0) { for (const m of [...g.members]) this.leaveChat(m, true); continue; }
      if ((g.speakT -= dt) > 0) continue;
      const prev = g.speaker;
      g.speaker = pick(g.members.filter((m) => m !== prev)) || g.members[0];
      g.speakT = rand(...TURN_TIME);
      const laugh = Math.random() < LAUGH_CHANCE;
      for (const m of g.members) {
        if (m === g.speaker) continue;
        if (laugh) m.laughT = rand(0.7, 1.1);
        else if (Math.random() < NOD_CHANCE) m.nodT = rand(0.5, 0.9);
      }
      if (laugh && Math.random() < 0.5) g.speaker.laughT = rand(0.6, 0.9);
    }
  }

  /** A walker passing close in front of someone sometimes waves, and they wave back. */
  greet(a) {
    if (a.greetCd > 0 || a.group || a.inspect || a.behavior !== 'wander' || !(a.speedNow > 0.1)) return;
    const p = a.person.position, fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    for (const o of this.agents) {
      if (o === a || o.frozen || o.group || o.inspect || o.greetCd > 0 || o.isCEO || o.carried) continue;
      const dx = o.person.position.x - p.x, dz = o.person.position.z - p.z, d = Math.hypot(dx, dz);
      if (d > GREET_DIST || (dx * fx + dz * fz) / d < 0.3) continue;
      a.greetCd = o.greetCd = rand(...GREET_CD);
      if (Math.random() > GREET_CHANCE) return;
      for (const [x, y] of [[a, o], [o, a]]) { x.waveT = rand(0.7, 1.0); x.lookAt = y; x.lookT = 1.4; }
      return;
    }
  }

  /** Turn the social timers into the smoothed pose overlay that pose() reads. */
  updateFx(a, dt) {
    const fx = a.fx, k = Math.min(1, dt * 7), ease = (v, on) => v + ((on ? 1 : 0) - v) * k;
    a.waveT = Math.max(0, a.waveT - dt); a.nodT = Math.max(0, a.nodT - dt); a.laughT = Math.max(0, a.laughT - dt);
    a.greetCd -= dt;
    if (a.lookT > 0 && (a.lookT -= dt) <= 0 && !a.group) a.lookAt = null;
    fx.wave = ease(fx.wave, a.waveT > 0);
    fx.talk = ease(fx.talk, a.group && a.group.speaker === a && a.inPlace);
    fx.nod = ease(fx.nod, a.nodT > 0);
    fx.laugh = ease(fx.laugh, a.laughT > 0);
    if (a.flinchDelay > 0) a.flinchDelay -= dt; else if (a.flinchT > 0) a.flinchT -= dt;
    const brace = this.time - a.braceAt < BRACE_HOLD ? a.braceK : 0;
    const fl = Math.max(brace, a.flinchT > 0 && !(a.flinchDelay > 0) ? a.flinchAmt : 0);
    fx.flinch += (fl - fx.flinch) * Math.min(1, dt * (fl > fx.flinch ? FLINCH_IN : FLINCH_OUT));
    // head turn: toward whoever they're looking at, or idle glances around while standing still
    let yaw = 0, rate = 4;
    if (a.inspect) a.lookAt = null;                                            // eyes front for the ID check
    else if (a === this.hovered) {                                             // hovered: look at the camera (at the origin)
      const p = a.person.position;
      let rel = Math.atan2(-p.x, -p.z) - a.heading;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      yaw = Math.max(-HOVER_NECK, Math.min(HOVER_NECK, rel)); rate = HOVER_TURN_RATE;
    } else if (a.lookAt && !a.lookAt.frozen) {
      const p = a.person.position, q = a.lookAt.person.position;
      let rel = Math.atan2(q.x - p.x, q.z - p.z) - a.heading;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      yaw = Math.max(-1, Math.min(1, rel));
    } else if (!(a.speedNow > 0.1) && !a.finale) {                          // (lined up at the end: eyes on the camera)
      if ((a.idleLookT -= dt) <= 0) { a.idleLookT = rand(1.2, 3.5); a.idleYaw = Math.random() < 0.35 ? 0 : rand(-0.8, 0.8); }
      yaw = a.idleYaw;
    }
    fx.yaw += (yaw - fx.yaw) * Math.min(1, dt * rate);
  }

  update(dt) {
    this.time += dt;
    this.updateGroups(dt);
    for (const a of this.agents) {
      const person = a.person;
      if (a.frozen) {
        a.freezeT = Math.min(1, a.freezeT + dt * 5);
        a.block.scale.setScalar(0.6 + 0.4 * a.freezeT + Math.sin(a.freezeT * Math.PI) * 0.15);
        if (a.sendOff && (a.sendOff.t += dt / SENDOFF_TIME) > 0) this.sendOffStep(a, dt);
        continue;
      }
      if (a.carried) { this.carryStep(a, dt); continue; }
      if (person.position.y > 0) this.fallStep(a, dt);                          // just let go of: dropping back down
      a.mode = 'walk'; a.px = person.position.x; a.pz = person.position.z;
      if (a.hurryT > 0) a.hurryT -= dt;
      if (a.leaving) this.exitStep(a, dt);
      else if (a.finale) this.finaleStep(a, dt);
      else if (a.inspect) this.inspectStep(a, dt);
      else if (a.entering && a.behavior !== 'follow') this.enterStep(a, dt);
      else if (a.group) this.chat(a, dt);
      else if (a.behavior === 'follow' && a.leader.inspect) a.speedNow = 0;     // assistants wait while their boss is checked
      else switch (a.behavior) {
        case 'wander': this.wander(a, dt, a.walkSpeed ??= rand(0.85, 1.25) * WALK_SPEED, true); break;
        case 'speed': this.wander(a, dt, SPEED_WALKER, false); break;
        case 'lead': this.wander(a, dt, LEAD_SPEED, true); break;
        case 'slow': this.wander(a, dt, SLOW_SPEED, true, 0.5, [1, 2.5]); break;          // ambles along
        case 'loiter': this.wander(a, dt, LOITER_SPEED, true, 1, [5, 9]); break;          // goes somewhere and stays a while
        case 'pace':
          a.mode = 'phone';
          if (a.pause > 0) { a.pause -= dt; a.speedNow = 0; break; }
          if (a.stuckT > STUCK_TIME) { a.stuckT = 0; a.target = a.target === a.paceA ? a.paceB : a.paceA; }
          if (this.move(a, PACE_SPEED, dt)) { a.target = a.target === a.paceA ? a.paceB : a.paceA; a.pause = rand(0.3, 0.9); }
          break;
        case 'pitch':
          if (a.pitchT > 0) {                 // stopped, pitching at someone
            a.pitchT -= dt; a.speedNow = 0; a.mode = 'pitch';
            const q = a.pitchTo.person.position, p = person.position;
            a.heading = angleLerp(a.heading, Math.atan2(q.x - p.x, q.z - p.z), dt * 6);
            break;
          }
          a.pitchCd -= dt;
          if (a.pitchCd <= 0) {
            const mark = this.agents.find((o) => o !== a && !o.frozen && !o.inspect && !o.entering && !o.leaving && !o.carried && o.person.position.distanceTo(person.position) < 1.8);
            if (mark) {
              a.pitchTo = mark; a.pitchT = rand(2.5, 3.5); a.pitchCd = rand(4, 7);
              if (mark.behavior === 'wander' && !mark.group) mark.pause = a.pitchT;
              mark.lookAt = a; mark.lookT = a.pitchT; mark.nodT = a.pitchT * 0.6;   // the mark turns and nods along
              break;
            }
          }
          this.wander(a, dt, WALK_SPEED, false); break;
        case 'follow': {
          if (a.leader.frozen) { a.behavior = 'wander'; a.path = null; break; }
          const L = a.leader, h = L.heading, o = a.offset;
          a.target = L.person.position.clone().add(new THREE.Vector3(o.x * Math.cos(h) + o.z * Math.sin(h), 0, -o.x * Math.sin(h) + o.z * Math.cos(h)));
          const d = a.target.distanceTo(person.position);
          if (this.move(a, Math.min(2.6, d * 3 + 0.2), dt) || d < 0.15) a.heading = angleLerp(a.heading, h, dt * 5);
          break;
        }
      }
      this.greet(a);
      this.updateFx(a, dt);
      const amp = Math.min(1, (a.speedNow || 0) / WALK_SPEED);
      a.amp += (amp - a.amp) * Math.min(1, dt * 10);
      a.phase += dt * (STEP_RATE[0] + (a.speedNow || 0) * STEP_RATE[1]);
      person.rotation.y = a.heading;
      pose(person, a.phase, a.amp, a.mode, this.time, a.fx);
      const body = person.userData.rig.body;
      body.rotation.x = 0; body.rotation.y = 0;
      if (a.fx.throw >= 0) {                   // throwing: lean back and turn the throwing shoulder away, then lunge forward
        const p = a.fx.throw, r = THROW_RELEASE, w = p < r ? Math.sin(p / r * Math.PI / 2) : Math.cos((p - r) / (1 - r) * Math.PI / 2);
        const fwd = p < r ? 0 : Math.sin((p - r) / (1 - r) * Math.PI);
        body.rotation.x += -THROW_WIND * (p < r ? w : 0) + 0.18 * fwd;
        body.rotation.y += p < r ? -THROW_TWIST * w : THROW_TWIST * 0.7 * fwd;
      }
      if (a.bumpT > 0) {                       // bumped: lean away from the push, then wobble back upright
        a.bumpT = Math.max(0, a.bumpT - dt);
        const e = a.bumpT / BUMP_TIME, k = BUMP_LEAN * a.bumpAmt * e * Math.cos((1 - e) * Math.PI * 3);
        const h = a.heading, lz = a.bumpX * Math.sin(h) + a.bumpZ * Math.cos(h), lx = a.bumpX * Math.cos(h) - a.bumpZ * Math.sin(h);
        body.rotation.x += lz * k; body.rotation.z -= lx * k;
      }
      if (a.fx.flinch > 0.01) {                // cowering: lean back a little and tremble
        body.rotation.x -= 0.14 * a.fx.flinch;
        body.rotation.z += Math.sin(this.time * 47 + a.fx.seed) * 0.025 * a.fx.flinch;
      }
      if (a.shakeT > 0) { a.shakeT -= dt; body.rotation.z += Math.sin(this.time * 60) * 0.18 * (a.shakeT / 0.4); }
    }
    this.collide();
    if (this.lineup?.onLined && this.lineup.members.every((a) => a.finale === 'stand')) {   // all in line: let the throwing begin
      const cb = this.lineup.onLined; this.lineup.onLined = null; cb();
    }
    if (this.agents.some((a) => a.left)) {                               // walked off the photo at the end of a round
      for (const a of this.agents) if (a.left) this.scene.remove(a.person);
      this.agents = this.agents.filter((a) => !a.left);
    }
    for (const a of this.agents) if (a.returning && this.area.contains(a.person.position, 0.3)) a.returning = false;   // back in the crowd
    for (const a of this.agents) {                                       // walked onto the street: start their usual routine
      if (!a.entering || a.inspect || !this.area.contains(a.person.position, 0.6)) continue;
      if (a.behavior === 'follow' && a.leader.entering) continue;
      a.entering = false; this.startBehavior(a);
    }
    for (const a of this.agents) this.headZoomStep(a, dt);
    // stuck check: walking but barely getting anywhere (pinned against people or ice)
    for (const a of this.agents) {
      if (a.frozen || a.carried || a.px === undefined) continue;
      const want = (a.speedNow || 0) * dt, got = Math.hypot(a.person.position.x - a.px, a.person.position.z - a.pz);
      a.stuckT = want > 0.002 && got < want * 0.35 ? a.stuckT + dt : Math.max(0, a.stuckT - dt);
    }
  }

  // ---- carrying ----

  /** Pick someone up by the head. Returns false if they can't be carried (frozen, being checked, leaving, lined up). */
  grab(a) {
    if (a.carried || a.frozen || a.inspect || a.leaving || a.finale || a.gone) return false;
    if (a.group) this.leaveChat(a, false);
    a.entering = false;
    Object.assign(a, { carried: true, pause: 0, pitchT: 0, returning: false, hurryT: 0, stuckT: 0, lookAt: null, fallV: 0, bumpT: 0,
      lift: a.person.position.y, swingX: 0, swingZ: 0, swingVX: 0, swingVZ: 0 });
    const p = a.person.position, ud = a.person.userData;
    a.hang = new THREE.Vector3(p.x, 0, p.z);              // where the feet would be if they hung straight down
    a.carryAt = a.hang.clone();                          // ...and where the cursor wants them (always at this depth)
    a.liftTo = CARRY_LIFT;
    a.person.rotation.set(0, a.heading, 0, 'ZXY');       // heading first, then the swing (about world x / z)
    a.person.position.y = 0; a.person.updateMatrixWorld(true);
    a.hangH = ud.headFrame.localToWorld(new THREE.Vector3(0, ud.eyeY, 0)).y;   // eye height: they hang from here
    a.person.position.y = a.lift;
    // the shadow stays on the ground under them (the person's own one would rise and swing with them)
    if (!this.carryShadow) { this.carryShadow = ud.shadow.clone(); this.scene.add(this.carryShadow); }
    ud.shadow.visible = false; this.carryShadow.visible = true;
    this.carryShadow.position.set(p.x, 0.01, p.z);
    return true;
  }

  /** Where the carried person should hang: feet (hanging straight down) over ground point p at their grab depth
   *  (p.z is ignored), lifted `lift` m. Kept on the street by sliding x back toward where they are now. */
  carryTo(a, p, lift = CARRY_LIFT) {
    if (!a.carried) return;
    const z = a.hang.z, ok = (x) => this.area.contains({ x, z });
    let x = p.x;
    if (!ok(x) && ok(a.hang.x)) {                        // bisect between the cursor's x and the (inside) current x
      let lo = a.hang.x, hi = x;
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
      x = lo;
    }
    a.carryAt.set(x, 0, z);
    a.liftTo = Math.max(CARRY_LIFT, Math.min(CARRY_LIFT_MAX, lift));
  }

  /** Let go: they drop from where they hang, then pick up their routine from the spot they landed on. */
  drop(a) {
    if (!a.carried) return;
    a.carried = false; a.fallV = 0;
    a.person.rotation.set(0, a.heading, 0, 'XYZ');
    a.person.position.set(a.hang.x, Math.max(0.001, a.lift), a.hang.z);
    a.person.userData.shadow.visible = true; if (this.carryShadow) this.carryShadow.visible = false;
    a.waveT = 0; a.pause = rand(0.6, 1.2); a.stuckT = 0;
    a.path = null; a.spot = null; this.startBehavior(a);
    a.socialCd = Math.max(a.socialCd, 3);
  }

  carryStep(a, dt) {
    const person = a.person, h = a.hang, k = 1 - Math.exp(-CARRY_EASE * dt);
    const ox = h.x, oz = h.z;
    h.x += (a.carryAt.x - h.x) * k;                        // depth (z) stays put
    a.lift += (a.liftTo - a.lift) * (1 - Math.exp(-LIFT_RATE * dt));
    // pendulum: moving them swings the feet back the other way, then they settle
    const vx = (h.x - ox) / dt, vz = (h.z - oz) / dt, cap = (v) => Math.max(-SWING_MAX, Math.min(SWING_MAX, v));
    a.swingVZ += (SWING_W * (cap(-vx * SWING_K) - a.swingZ) - SWING_D * a.swingVZ) * dt; a.swingZ += a.swingVZ * dt;
    a.swingVX += (SWING_W * (cap(vz * SWING_K) - a.swingX) - SWING_D * a.swingVX) * dt; a.swingX += a.swingVX * dt;
    a.heading = angleLerp(a.heading, Math.atan2(-h.x, -h.z), dt * 6);      // turn to face the camera
    a.speedNow = 0; a.waveT = Math.max(a.waveT, 0.2);                       // keep waving
    this.updateFx(a, dt);
    a.phase += dt * KICK_RATE; a.amp = KICK_AMP;                             // legs kicking
    pose(person, a.phase, KICK_AMP, 'walk', this.time, a.fx);
    const body = person.userData.rig.body; body.rotation.x = 0; body.rotation.y = 0; body.position.y = 0;
    // hang from the eyes: rotate about them, so the head stays under the cursor while the body swings
    person.rotation.set(a.swingX + Math.sin(this.time * 2.3 + a.fx.seed) * 0.03, a.heading, a.swingZ + Math.sin(this.time * 1.7 + a.fx.seed) * 0.04, 'ZXY');
    const off = _hang.set(0, a.hangH, 0).applyEuler(person.rotation);
    person.position.set(h.x, a.lift + a.hangH, h.z).sub(off);
    this.carryShadow.position.set(h.x, 0.01, h.z);
  }

  /** Falling back down after being dropped; a little wobble on landing. */
  fallStep(a, dt) {
    const p = a.person.position;
    a.fallV = (a.fallV || 0) - DROP_G * dt; p.y += a.fallV * dt;
    if (p.y > 0) return;
    p.y = 0; a.fallV = 0;
    const t = Math.random() * Math.PI * 2;
    a.bumpT = BUMP_TIME; a.bumpX = Math.sin(t); a.bumpZ = Math.cos(t); a.bumpAmt = 0.8;
    this.onLand?.(a);
  }

  // ---- ID check ----

  /** Call someone up to the camera. onPresent(a) fires once they're standing there facing it. */
  inspect(a, onPresent) {
    if (a.group) this.leaveChat(a, false);
    if (a.entering) { a.entering = false; this.startBehavior(a); }
    a.inspect = 'approach'; a.onPresent = onPresent; a.away = null;
    a.home = this.area.clamp(a.person.position.clone()); a.pause = 0; a.pitchT = 0; a.returning = false; a.hurryT = 0;
    a.target = INSPECT_SPOT.clone();
  }

  inspectStep(a, dt) {
    const p = a.person.position;
    if (a.inspect === 'approach') {
      if (this.move(a, INSPECT_SPEED, dt) || (a.stuckT > STUCK_TIME && p.distanceTo(INSPECT_SPOT) < 1.2)) {
        a.inspect = 'present'; a.waveT = 0.9;                              // "hello!"
        const cb = a.onPresent; a.onPresent = null; cb?.(a);
      }
      return;
    }
    a.speedNow = 0;
    a.heading = angleLerp(a.heading, Math.atan2(-p.x, -p.z), dt * 6);        // face the camera (at the origin)
    this.throwStep(a, dt);                                                     // throwing back at the player
  }

  /** Let them go: they walk back to where they were picked from and carry on. */
  release(a) {
    a.inspect = null; a.onPresent = null; a.returning = true; a.stuckT = 0;
    if (a.throwT != null) { a.throwT = null; a.fx.throw = -1; a.onRelease = null; a.person.userData.snowball.visible = false; }   // cut short
    a.hurryT = RELEASE_HURRY;                                            // hurry back out of the way
    a.target = a.behavior === 'pace' ? a.paceA : a.home.clone();
    a.socialCd = Math.max(a.socialCd, 4);
    a.path = []; a.spot = null;                              // walk back first, then a new errand
  }

  /** The player's throw is nearly there: `a` cowers by k (0..1). Keep calling while it changes; it relaxes once it stops. */
  brace(a, k) { a.braceK = k; a.braceAt = this.time; }

  /** The snowball is in the air: `a` cowers fully for `time` s, and people nearby flinch too (less, the further away). */
  flinch(a, time) {
    a.flinchT = time; a.flinchAmt = 1; a.flinchDelay = 0;
    const p = a.person.position;
    for (const o of this.agents) {
      if (o === a || o.frozen || o.leaving) continue;
      const d = o.person.position.distanceTo(p);
      if (d > FLINCH_NEAR) continue;
      o.flinchAmt = FLINCH_NEAR_AMT * (1 - d / FLINCH_NEAR) + 0.15; o.flinchDelay = rand(0.05, 0.2); o.flinchT = time + rand(0.2, 0.5);
    }
  }

  /** Freeze someone being inspected; after `delay` s the ice block slowly heads off into the distance and fades. */
  freezeAndSendOff(a, delay = 1.0) {
    a.inspect = null; a.onPresent = null;
    this.freeze(a);
    const p = a.person.position, dir = new THREE.Vector3(p.x * 0.25, 0, -1).normalize();   // down the street, away from the camera
    a.sendOff = { from: p.clone(), dir, t: -delay / SENDOFF_TIME, fading: false };
  }

  sendOffStep(a, dt) {
    const so = a.sendOff, k = Math.min(1, so.t), person = a.person;
    const e = k * k * (3 - 2 * k) * 0.6 + k * k * 0.4;                           // slow start, eases into the distance
    person.position.copy(so.from).addScaledVector(so.dir, e * SENDOFF_DIST);
    person.rotation.y += dt * SENDOFF_SPIN * (0.3 + k);
    if (k > 0 && !so.fading) this.startFade(a);
    if (k > FADE_FROM) this.setOpacity(a, 1 - (k - FADE_FROM) / (1 - FADE_FROM));
    if (k >= 1) this.retire(a);
  }

  /** Give the person (and their ice block) their own transparent copies of every material, so fading them doesn't
   *  fade anyone else sharing a material (drawn faces and the ice material are shared). Outlines are hidden. */
  startFade(a) {
    a.sendOff.fading = true;
    a.person.userData.setOutline(null);
    const i = this.hitboxes.indexOf(a.person.userData.hitbox); if (i >= 0) this.hitboxes.splice(i, 1);   // no more hover / clicks
    const fadeMats = a.sendOff.mats = [];
    const own = (m) => { if (!m.visible) return m; const c = m.clone(); c.transparent = true; c.userData.baseOpacity = m.opacity; fadeMats.push(c); return c; };
    a.person.traverse((o) => {
      if (!o.material || o === a.person.userData.hitbox) return;
      o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
    });
  }

  setOpacity(a, k) {
    for (const m of a.sendOff.mats) m.opacity = m.userData.baseOpacity * Math.max(0, k);
    if (k < 0.5) a.person.traverse((o) => { o.castShadow = false; });          // a cast shadow can't fade, so drop it
  }

  /** Gone for good: out of the scene and out of everyone's way (they still count as frozen for the score). */
  retire(a) {
    a.sendOff = null; a.gone = true;
    this.scene.remove(a.person);
    this.agents = this.agents.filter((o) => o !== a);
    this.retired.push(a);
  }

  /** Agent under the ray, or null. */
  pick(raycaster) {
    const hit = raycaster.intersectObjects(this.hitboxes, false)[0];
    return hit ? hit.object.userData.agent : null;
  }

  /** The person under the cursor (or null): their head swells up, Find Mii style. */
  setHover(a) { this.hovered = a && !a.frozen ? a : null; }

  headZoomStep(a, dt) {
    const want = a === this.hovered ? HOVER_HEAD : 1, z = a.headZoom ?? 1;
    if (z === want) return;
    a.headZoom = Math.abs(want - z) < 0.002 ? want : z + (want - z) * Math.min(1, dt * HOVER_HEAD_RATE);
    const ud = a.person.userData, k = a.headZoom;
    ud.headFrame.scale.set((ud.look.headWidth || 1) * k, k, k);
    ud.hitbox.scale.y = 1 + (HOVER_HIT - 1) * (k - 1) / (HOVER_HEAD - 1);
  }

  setHighlight(a, on) { if (a && !a.frozen) a.person.userData.setOutline(on ? HIGHLIGHT : a.released ? RELEASED_OUTLINE : null); }

  /** Mark someone the player checked and let go: a green wash over them (face included) and a mint outline. */
  markReleased(a) {
    if (a.released || a.frozen) return;
    a.released = true;
    for (const m of a.person.userData.mats) m.color.lerp(RELEASED_TINT, RELEASED_TINT_AMT);
    a.person.userData.setOutline(RELEASED_OUTLINE);
  }

  freeze(a) {
    a.frozen = true; a.freezeT = 0;
    a.block = encase(a.person);
    // stand still, but keep any flinch: they're frozen cowering behind their arms
    const { flinch, hand, seed } = a.fx;
    pose(a.person, 0, 0, a.mode === 'pitch' ? 'pitch' : a.mode, this.time, { talk: 0, wave: 0, nod: 0, laugh: 0, yaw: 0, flinch, hand, seed });
  }

  shake(a) { a.shakeT = 0.4; }
}
