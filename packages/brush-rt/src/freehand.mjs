const clamp = (value, minimum = 0, maximum = 1) => Math.max(minimum, Math.min(maximum, value));

// Operate in screen pixels so the same hand movement gets the same correction
// at different zoom levels. Keep the original timestamps and brush sensors.
export class FreehandPath {
  constructor(scale, constant, fast, speedMode, strong = false, distance = false, studio = false, refined = false) {
    // Earlier records must keep the exact filter and sample boundaries they
    // were drawn with, including the old corner reset.
    this.refined = refined;
    this.aligned = 0;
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
    // The input filter skips this method on pressure-only updates. Keep
    // the incoming chord even when position smoothing itself is disabled.
    if (this.refined) {
      this.approach = previous;
      this.motionTime = point.t;
    }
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
    // A reset produces an apparently perfect direction for a single step.
    // Require an actual approach before another sub-7px turn can reset us,
    // or alternating pen noise defeats even maximum stabilization.
    const coherent = !this.refined || this.aligned >= 2 && this.runLength >= 3;
    const steadyApproach = last && coherent && heading > (this.refined ? .015 : .045) && heading >= .94 * this.activity &&
      (last.dx * this.vx + last.dy * this.vy) * scale >= .94 * last.length * heading;
    const dot = last && (last.dx * dx + last.dy * dy) * scale * scale;
    const corner = shorterMove >= (steadyApproach ? (this.refined ? .15 : .45) : 7) &&
      dot < .65 * last.length * length;
    if (this.refined) this.aligned = last && dot > .94 * last.length * length ? this.aligned + 1 : 0;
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
    const time = strength * (1 + (this.refined ? 54 : 72) * (1 - pace) ** 2);
    // A spatial low pass keeps smoothing active even for sparse, slow input.
    // Fade it out on fast strokes and keep the corner reset above.
    const spatial = this.distance ? 4.5*strength**2*(1-pace)**2 : 0;
    const duration = Math.min(dt / time, spatial ? length/spatial : Infinity);
    const weight = -Math.expm1(-duration);
    if (this.refined) {
      // Integrate both exponential filters along the straight segment between
      // observations. A long interval no longer counts as time spent sitting
      // still on its endpoint. Both axes use the same elapsed time/distance.
      const decay = 1 - weight, mean = duration ? weight / duration : 1;
      const moment = decay ? duration * decay : 0;
      this.trendX = point.x + decay*(this.trendX-previous.x) + moment*(this.x-previous.x) - (2*mean-decay)*dx;
      this.trendY = point.y + decay*(this.trendY-previous.y) + moment*(this.y-previous.y) - (2*mean-decay)*dy;
      this.x = point.x + decay*(this.x-previous.x) - mean*dx;
      this.y = point.y + decay*(this.y-previous.y) - mean*dy;
    } else {
      this.x += (point.x - this.x) * weight;
      this.y += (point.y - this.y) * weight;
      this.trendX += (this.x - this.trendX) * weight;
      this.trendY += (this.y - this.trendY) * weight;
    }
    // Full trend compensation can amplify a modest tremor at low strength.
    // Back it off when travel reverses, less so on long smoothing windows.
    const shake = clamp((this.activity-travelSpeed)*(this.refined ? 26 : 14));
    const trend = this.refined ? 1 - .6*shake*clamp(1.65-1.35*strength) : 1;
    let offsetX = (point.x - this.x - trend*(this.x - this.trendX)) * scale;
    let offsetY = (point.y - this.y - trend*(this.y - this.trendY)) * scale;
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
      if(alignment>.8&&travelSpeed>(this.refined ? .005 : .035)){
        const ux=this.vx/travelSpeed,uy=this.vy/travelSpeed;
        const advance=this.refined ? (offsetX*ux+offsetY*uy)*clamp((alignment-.94)*18)
          : (offsetX*ux+offsetY*uy)*clamp((alignment-.8)*4)*(.5+.5*pace);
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
      while (history.length > (this.refined ? 24 : 7) || history[0].t < point.t - 56) history.shift();
      const amount = clamp((strength-.7)/.3) ** 2 * shake * (1-pace);
      if (amount && history.length > 1) {
        let ax = 0, ay = 0;
        for (const p of history) { ax += p.x-x; ay += p.y-y; }
        if (this.refined) {
          // Smooth primarily across the path, removing most of the additional
          // delay in its travel direction. Fade out near a stationary point.
          const tx = this.x-this.trendX, ty = this.y-this.trendY;
          const along = .7*(ax*tx+ay*ty) / Math.max(tx*tx+ty*ty, 2/(scale*scale));
          ax -= along*tx;
          ay -= along*ty;
        }
        const gain = Math.min(amount / history.length, 4 / (scale * Math.max(1e-9,Math.hypot(ax,ay))));
        const nx = x+ax*gain, ny = y+ay*gain;
        if (Math.hypot(nx-point.x,ny-point.y)*scale <= (this.studio?bound:9)) return {...point,x:nx,y:ny};
      }
    }
    return {...point,x,y};
  }

  // Some short marks produce down/up only. Treat a nearby release as a
  // position, never as pressure. Reject a stale, reversed or jumping lift.
  // All bounds are in display pixels so zoom cannot change this decision.
  endpoint(before, contact, release) {
    if (!release || release.t < contact.t || release.t - contact.t > 80) return contact;
    const dx = release.x - contact.x, dy = release.y - contact.y;
    const length = Math.hypot(dx, dy), pixels = length * this.scale;
    if (pixels < .65 || pixels > 16) return contact;
    if (this.refined && before && before.x === contact.x && before.y === contact.y) {
      if (release.t - this.motionTime > 80) return contact;
      before = this.approach;
    }
    if (!before) return release;
    const ax = contact.x - before.x, ay = contact.y - before.y;
    const approach = Math.hypot(ax, ay);
    if (approach * this.scale < .1 || ax*dx + ay*dy < .5*approach*length) return contact;
    return release;
  }

  // Estimate the local curve from the two latest observed chords. The curve
  // moves monotonically along its chord, stays close to it, and lands on the
  // observed endpoint. A corner starts a straight segment immediately.
  segment(earlier, start, end, chord) {
    const previousTangent = this.tangent;
    this.tangent = undefined;
    if (!earlier || !this.strength || this.corner) return null;
    const {scale} = this;
    const ax = start.x - earlier.x, ay = start.y - earlier.y;
    const dx = end.x - start.x, dy = end.y - start.y;
    const before = Math.hypot(ax, ay), length = chord ?? Math.hypot(dx, dy);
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

function splineKnot(controls,radius,duration,scale) {
  const mid=controls.at(-1);
  let sx=mid.x,sy=mid.y;
  // Integrate each piece of the input polyline over three equal
  // intervals. Averaging inside each bin prevents aliasing on dense
  // tablets. Evaluate a uniform cubic B-spline at the central knot
  // of those control averages (weights 1/6, 4/6, 1/6).
  let d=0;
  for(let i=controls.length-1; i>0 && d<3; i--){
    const a=controls[i], b=controls[i-1];
    const span=1.5*Math.max(Math.hypot(a.x-b.x,a.y-b.y)*scale/radius,(a.t-b.t)/duration);
    const start=d,stop=Math.min(3,d+span);
    while(d<stop){
      const bin=Math.floor(d), next=Math.min(stop,bin+1);
      const f=((d-start)+(next-start))/(2*span);
      const w=(next-d)*(bin===1?4:1)/6;
      sx+=w*(a.x-mid.x+(b.x-a.x)*f);
      sy+=w*(a.y-mid.y+(b.y-a.y)*f);
      d=next;
    }
  }
  if(d<3){
    const w=(clamp(1-d)+4*clamp(2-d)+clamp(3-d))/6;
    sx+=w*(controls[0].x-mid.x);
    sy+=w*(controls[0].y-mid.y);
  }
  return {sx,sy};
}

// New strokes only. Keep the old position filter intact for recorded artwork.
// Controls are midpoints: alternating offsets cancel even when the digitizer
// only supplies one contact per frame. Distances are in display pixels.
export class SplinePath extends FreehandPath {
  controls = [];
  smoothDense = true;

  position(point, previous, pointerType) {
    const last = this.tip;
    this.tip = this.follow(point, previous, pointerType, last);
    return this.tip;
  }

  follow(point, previous, pointerType, last) {
    const incoming = this.motion;
    const aligned = this.aligned;
    const approach = this.runLength;
    const base = super.position(point, previous);
    this.pivot = null;
    const controls = this.controls;
    const strength = this.strength;
    if (!previous || !strength || point.t - previous.t > 100) {
      controls.length = 0;
      return base;
    }

    const {scale, motion} = this;
    const touch = pointerType === 'touch';
    // An isolated change of bearing after a consistent approach can be a
    // vertex. Never infer a series of corners from two long chords alone.
    const dot = incoming && (incoming.dx*motion.dx + incoming.dy*motion.dy)*scale*scale;
    const steady = aligned >= 3 && approach >= (touch ? 6 : 2);
    const firstBend = controls.length===1 && incoming && Math.min(incoming.length,motion.length)>=12;
    this.corner = !!(incoming && (steady || firstBend) &&
      motion.length >= (touch ? 1 : .15) && dot < .48*incoming.length*motion.length);
    if (this.corner) {
      controls.length = 0;
      this.pivot = previous;
      return point;
    }

    const mid = {x:(previous.x+point.x)/2, y:(previous.y+point.y)/2,
      t:(previous.t+point.t)/2};
    const prior = controls.at(-1);
    const reach = clamp((strength-.65)/.35);
    const bound = 1 + strength*(touch ? 5 : 4) + 7*reach**2;
    if (controls.length === 32) controls.shift();
    controls.push(mid);
    if (!prior) {
      this.turn=0;
      // Start moving immediately, leaving room for the first curve.
      const delay = reach*Math.min(.55,bound/motion.length,30/Math.max(1,point.t-previous.t));
      return {...point,x:base.x-(base.x-previous.x)*delay,y:base.y-(base.y-previous.y)*delay};
    }
    const dx = mid.x-prior.x, dy = mid.y-prior.y;
    mid.dx=dx;mid.dy=dy;
    const step = Math.hypot(dx,dy)*scale;
    const dt = Math.max(1,mid.t-prior.t);

    // Blend the ordinary low-lag response into a local uniform cubic
    // B-spline. Its knot spacing grows towards 100%, without buffering
    // the tip until another event arrives.
    const u = clamp((strength-.65)/.15);
    const spline = u*u*(3-2*u);
    const radius = Math.max(step*(.85+.85*reach), (touch ? 6 : 5) + (touch ? 12 : 10)*reach);
    const duration = 16 + (touch ? 26 : 20)*reach;
    let x = (mid.x+prior.x)/2, y = (mid.y+prior.y)/2;
    if (spline) {
      const {sx,sy}=splineKnot(controls,radius,duration,scale);
      x+=(sx-x)*spline; y+=(sy-y)*spline;
    }

    // Use an averaged heading rather than the last noisy chord for
    // catch-up. Confidence drops on reversals and near a stationary tip.
    const count=Math.min(controls.length>>1,Math.max(4,Math.min(10,Math.round(48/dt))));
    let tx=0,ty=0;
    for(let i=0;i<count;i++){
      tx+=controls.at(-1-i).x-controls.at(-1-count-i).x;
      ty+=controls.at(-1-i).y-controls.at(-1-count-i).y;
    }
    const norm=Math.max(1e-9,Math.hypot(tx,ty));
    tx/=norm;ty/=norm;
    // Compare the heading to its earlier estimate to avoid cutting
    // across an intentional curve when catching up.
    const past = controls.at(-1-count);
    let turn=0;
    if(past?.count===count && count>=3 && norm*scale>count*6){
      const angle=Math.atan2(ty*past.tx-tx*past.ty,tx*past.tx+ty*past.ty);
      turn=angle/count;
    }
    mid.tx=tx; mid.ty=ty; mid.count=count;
    this.turn=this.turn*.45+turn*.55;
    const rotate=this.turn*(count-.6-reach*2.4);
    const cos=Math.cos(rotate), sin=Math.sin(rotate);
    [tx,ty]=[tx*cos-ty*sin,ty*cos+tx*sin];
    const confidence=clamp(norm*scale/(count*5));
    const along=Math.max(0,tx*(point.x-x)+ty*(point.y-y));
    // A sudden increase in speed must never pull the tip back over
    // already painted ink. Limit lag by recent time and screen distance.
    const progress=(point.x-last.x)*tx+(point.y-last.y)*ty;
    const lag=Math.min(bound*.82, norm*scale/count/count*30/dt, Math.max(0,progress)*scale*.83);
    const recover=Math.max(along*confidence*(.95-.85*reach),along-lag/scale);
    x+=tx*recover;
    y+=ty*recover;
    const limit = Math.min(1,bound/Math.max(1e-9,Math.hypot(x-point.x,y-point.y)*scale));
    x=point.x+(x-point.x)*limit;
    y=point.y+(y-point.y)*limit;

    // The v2 time filter already suppresses dense slow input. Add a
    // speed-independent response for sparse input, especially finger ink.
    const sparse = clamp(Math.max(step/7,step/dt/.6));
    const assist = clamp(strength*(touch ? 1.55 : 1.1))*(.1+.9*sparse);
    // Sparse, consistently bending controls describe an arc. Keep the
    // short, original curve interpolation when a long average cuts inside.
    const bend=Math.max(Math.abs(this.turn)*step,Math.abs(dx*(prior.dy??0)-dy*(prior.dx??0))*scale*scale/Math.max(1,step));
    // Dense, slow contacts need temporal damping too. Estimate forward
    // travel from multiple chords so vibration does not turn it off.
    const spacing=norm*scale/(count*count);
    const dense=this.smoothDense ? clamp((.55-spacing/dt)/.25)*clamp((7-spacing)/2) : 0;
    const mix = (1-.65*dense)*(assist+(1-assist)*spline)*(1-clamp((bend-3.2)/2.2)*clamp((step-9)/7));
    x=base.x+(x-base.x)*mix;
    y=base.y+(y-base.y)*mix;
    if(dense){
      const alpha=dense*Math.exp(-dt/(strength*(touch?22:18)));
      x+=(last.x-x)*alpha;
      y+=(last.y-y)*alpha;
      // A quick flick after a slow start can outrun the average speed.
      const gap=Math.hypot(x-point.x,y-point.y)*scale;
      if(gap>bound){
        x=point.x+(x-point.x)*bound/gap;
        y=point.y+(y-point.y)*bound/gap;
      }
    }
    return {...point,x,y};
  }

  segment(earlier,start,end,chord) {
    const pivot = this.pivot;
    this.pivot = null;
    if (pivot && Math.hypot(pivot.x-start.x,pivot.y-start.y)*this.scale > .05) {
      this.tangent = undefined;
      const before=Math.hypot(pivot.x-start.x,pivot.y-start.y);
      const after=Math.hypot(pivot.x-end.x,pivot.y-end.y);
      return {via:{x:pivot.x,y:pivot.y,t:start.t+(end.t-start.t)*before/(before+after)}};
    }
    return super.segment(earlier,start,end,chord);
  }

  // Join the outstanding tip to the accepted contact with the same tangent
  // as the live stroke. Never extrapolate beyond the contact on release.
  finishSegment(earlier,start,end,chord) {
    return this.strength>.65 ? super.segment(earlier,start,end,chord) : null;
  }
}
