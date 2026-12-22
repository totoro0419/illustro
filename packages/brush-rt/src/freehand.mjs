const clamp = (value, minimum = 0, maximum = 1) => Math.max(minimum, Math.min(maximum, value));

// Operate in screen pixels so the same hand movement gets the same correction
// at different zoom levels. Keep the original timestamps and brush sensors.
export class FreehandPath {
  constructor(scale, constant, fast, speedMode, strong = false, distance = false, studio = false) {
    this.distance = distance;
    this.studio = studio;
    this.runLength = 0;
    this.recent = strong ? [] : null;
    this.scale = scale;
    this.constant = constant;
    this.fast = speedMode === 'reduce' ? -fast : fast;
    this.vx = this.vy = this.activity = 0;
    this.strength = constant;
  }

  position(point, previous) {
    if (!this.constant && this.fast <= 0) return point;
    if (!previous) {
      this.x = this.trendX = point.x;
      this.y = this.trendY = point.y;
      return point;
    }

    const {scale} = this;
    const dt = Math.max(1, point.t - previous.t);
    const dx = point.x - previous.x, dy = point.y - previous.y;
    const length = Math.hypot(dx, dy) * scale;
    const speed = length / dt;
    const last = this.motion;
    this.motion = {dx, dy, length};
    const heading = Math.hypot(this.vx, this.vy);
    // A large turn on a coherent approach is a corner. Small alternating
    // movements keep passing through the position filter as hand tremor.
    const shorterMove = Math.min(length, last?.length ?? 0);
    const steadyApproach = last && heading > .045 && heading >= .94 * this.activity &&
      (last.dx * this.vx + last.dy * this.vy) * scale >= .94 * last.length * heading;
    const corner = shorterMove >= (steadyApproach ? .45 : 7) &&
      (last.dx * dx + last.dy * dy) * scale * scale < .65 * last.length * length;
    this.corner = corner;
    if(this.studio){
      // Stroke-start travel and travel since the last intentional turn are in
      // screen pixels. Reduce spatial lag on tiny marks without resetting the
      // slow-motion filter on repeated small reversals.
      this.runLength = corner ? 0 : Math.min(18,this.runLength+length);
      if(dt>100){
        this.vx=this.vy=this.activity=this.runLength=0;
        this.motion=undefined;
        this.x=this.trendX=point.x;
        this.y=this.trendY=point.y;
        this.corner=true;
        if(this.recent)this.recent.length=0;
        return point;
      }
    }

    const velocityWeight = last && !corner ? -Math.expm1(-dt / 28) : 1;
    this.vx += (dx * scale / dt - this.vx) * velocityWeight;
    this.vy += (dy * scale / dt - this.vy) * velocityWeight;
    this.activity += (speed - this.activity) * velocityWeight;
    const travelSpeed = Math.hypot(this.vx, this.vy);
    const pace = clamp(travelSpeed / .95);
    const strength = this.strength = clamp(this.constant + this.fast * pace);
    if (!strength || corner) {
      if (this.recent) this.recent.length = 0;
      this.x = this.trendX = point.x;
      this.y = this.trendY = point.y;
      return point;
    }

    // Two time-based position averages estimate a trend without amplifying
    // the changes in direction between individual input points.
    const time = strength * (1 + 72 * (1 - pace) ** 2);
    // A spatial low pass keeps smoothing active even for sparse, slow input.
    // Fade it out on fast strokes and keep the corner reset above.
    const spatial = this.distance ? 4.5*strength**2*(1-pace)**2 : 0;
    const weight = -Math.expm1(-Math.min(dt / time, spatial ? length/spatial : Infinity));
    this.x += (point.x - this.x) * weight;
    this.y += (point.y - this.y) * weight;
    this.trendX += (this.x - this.trendX) * weight;
    this.trendY += (this.y - this.trendY) * weight;
    let offsetX = (point.x - this.x - (this.x - this.trendX)) * scale;
    let offsetY = (point.y - this.y - (this.y - this.trendY)) * scale;
    // When the pen stops, keep the estimate from creeping past the contact.
    if (length < .04 && travelSpeed > .025) {
      const ux = this.vx / travelSpeed, uy = this.vy / travelSpeed;
      const overshoot = Math.min(0, offsetX * ux + offsetY * uy);
      offsetX -= overshoot * ux;
      offsetY -= overshoot * uy;
    }
    let bound = strength * (9 - 4 * pace);
    if(this.studio) {
      const alignment=travelSpeed/Math.max(.001,this.activity);
      // Permit stronger smoothing across the path than along it. Catch up
      // gently on a clean approach, never extrapolate beyond a contact.
      if(alignment>.8&&travelSpeed>.035){
        const ux=this.vx/travelSpeed,uy=this.vy/travelSpeed;
        const advance=(offsetX*ux+offsetY*uy)*clamp((alignment-.8)*4)*(.5+.5*pace);
        offsetX-=advance*ux;offsetY-=advance*uy;
      }
      bound=Math.min(bound,.42+this.runLength*.47);
    }
    const limit = Math.min(1, bound / Math.max(1e-9, Math.hypot(offsetX, offsetY)));
    const x = point.x - offsetX * limit / scale, y = point.y - offsetY * limit / scale;
    // Only new strokes opt in. Average recent estimates during alternating
    // motion, never delaying a steady approach, corner, or sparse fast arc.
    if (this.recent) {
      const history = this.recent;
      history.push({x,y,t:point.t});
      while (history.length > 7 || history[0].t < point.t - 56) history.shift();
      const amount = clamp((strength-.7)/.3) ** 2 * clamp((this.activity-travelSpeed)*14) * (1-pace);
      if (amount && history.length > 1) {
        let ax = 0, ay = 0;
        for (const p of history) { ax += p.x-x; ay += p.y-y; }
        const gain = Math.min(amount / history.length, 4 / (scale * Math.max(1e-9,Math.hypot(ax,ay))));
        const nx = x+ax*gain, ny = y+ay*gain;
        if (Math.hypot(nx-point.x,ny-point.y)*scale <= (this.studio?bound:9)) return {...point,x:nx,y:ny};
      }
    }
    return {...point,x,y};
  }

  // Estimate the local curve from the two latest observed chords. The curve
  // moves monotonically along its chord, stays close to it, and lands on the
  // observed endpoint. A corner starts a straight segment immediately.
  segment(earlier, start, end) {
    const previousTangent = this.tangent;
    this.tangent = undefined;
    if (!earlier || !this.strength || this.corner) return null;
    const {scale} = this;
    const ax = start.x - earlier.x, ay = start.y - earlier.y;
    const dx = end.x - start.x, dy = end.y - start.y;
    const before = Math.hypot(ax, ay), length = Math.hypot(dx, dy);
    if (Math.min(before, length) * scale < 1.5) return null;
    const turn = Math.atan2(ax * dy - ay * dx, ax * dx + ay * dy);
    if (Math.abs(turn) >= .85) return null;

    const amount = Math.min(1, this.strength * 5);
    const bend = clamp(turn * length / (before + length), -.42, .42) * amount;
    const heading = Math.atan2(dy, dx);
    let startBend = -bend;
    if (previousTangent !== undefined) {
      const relative = Math.atan2(Math.sin(previousTangent - heading), Math.cos(previousTangent - heading));
      if (Math.abs(relative - startBend) < .22 && Math.abs(relative) <= .42) startBend = relative;
    }
    const limit = Math.min(length * .15, 12 / scale);
    const first = clamp(Math.tan(startBend) * length / 3, -limit, limit);
    const last = clamp(-Math.tan(bend) * length / 3, -limit, limit);
    const deviation = Math.max(Math.abs(first), Math.abs(last));
    if (deviation * scale < .13) return null;
    this.tangent = heading + Math.atan2(-last, length / 3);

    // Bound the number of segments even for a sparse sample on a large canvas.
    const tolerance = .22 / Math.max(1, scale);
    const steps = clamp(Math.ceil(Math.sqrt(2 * deviation / tolerance)), 2, 12);
    return {steps, nx: -dy / length, ny: dx / length, first, last};
  }
}
