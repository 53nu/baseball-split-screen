"use strict";

window.DiamondField = (() => {
  const TAU = Math.PI * 2;
  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  const at = (x, y, z) => ({ x, y, z });
  const pitchRelease = Object.freeze(at(.58, 2.11, 17.28));
  const blend = (a, b, amount) => a + (b - a) * amount;
  const smooth = (n) => n * n * (3 - 2 * n);

  function samplePose(time, poses) {
    const next = poses.findIndex(pose => pose[0] > time);
    if (next < 1) return poses[next === 0 ? 0 : poses.length - 1].slice(1);
    const a = poses[next - 1], b = poses[next];
    const progress = smooth((time - a[0]) / (b[0] - a[0]));
    return a.slice(1).map((value, i) => blend(value, b[i + 1], progress));
  }
  const minus = (a, b) => at(a.x - b.x, a.y - b.y, a.z - b.z);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const cross = (a, b) => at(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const norm = (v) => {
    const length = Math.hypot(v.x, v.y, v.z);
    return at(v.x / length, v.y / length, v.z / length);
  };
  const axes = {
    pitch: [at(.04, 1.73, 18.84), at(0, .68, 2)],
    bat: [at(-.74, 1.75, -2.75), at(-.18, .18, 10.3)],
  };
  const grass = ["#3f6c44", "#345d3c"];
  const batColor = { top: "#b65b4f", dark: "#672f2d", trim: "#f1dbbf", hat: "#853c38", peak: "#431f22" };
  const pitchColor = { top: "#e7ddc7", dark: "#929e83", trim: "#457259", hat: "#305647", peak: "#19372d" };

  function makeView(canvas, role) {
    const context = canvas.getContext("2d");
    const court = document.createElement("canvas");
    const ground = court.getContext("2d");
    const [eye, focus] = axes[role];
    const forward = norm(minus(focus, eye));
    const right = norm(cross(forward, at(0, 1, 0)));
    const up = cross(right, forward);
    let w = 0;
    let h = 0;
    let focal = 0;
    let dpr = 1;

    function camera(point) {
      const offset = minus(point, eye);
      return at(dot(offset, right), dot(offset, up), dot(offset, forward));
    }

    function fromCamera(point) {
      return { x: w / 2 + point.x * focal / point.z, y: h * .49 - point.y * focal / point.z, scale: focal / point.z };
    }

    function project(point) {
      const p = camera(point);
      return p.z > .4 ? fromCamera(p) : null;
    }

    function aimAt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (!focal || !rect.width || !rect.height) return { x: 0, y: 1.3 };
      const x = ((clientX - rect.left) * w / rect.width - w / 2) / focal;
      const y = (h * .49 - (clientY - rect.top) * h / rect.height) / focal;
      const ray = at(forward.x + x * right.x + y * up.x, forward.y + x * right.y + y * up.y, forward.z + x * right.z + y * up.z);
      const t = -eye.z / ray.z;
      return { x: eye.x + t * ray.x, y: eye.y + t * ray.y };
    }

    function shape(ctx, points, fill, stroke, weight = 1) {
      if (points.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
      if (fill) {
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = weight;
        ctx.stroke();
      }
    }

    function world(ctx, points, fill) {
      const clipped = [];
      const inCamera = points.map(camera);
      for (let i = 0; i < inCamera.length; i++) {
        const old = inCamera[(i + inCamera.length - 1) % inCamera.length];
        const next = inCamera[i];
        if ((old.z >= .5) !== (next.z >= .5)) {
          const t = (.5 - old.z) / (next.z - old.z);
          clipped.push(at(old.x + (next.x - old.x) * t, old.y + (next.y - old.y) * t, .5));
        }
        if (next.z >= .5) clipped.push(next);
      }
      shape(ctx, clipped.map(fromCamera), fill);
    }

    function groundBox(x1, x2, z1, z2, color, y = 0) {
      world(ground, [at(x1,y,z1), at(x2,y,z1), at(x2,y,z2), at(x1,y,z2)], color);
    }

    function arc(x, z, rx, rz, y = 0) {
      return Array.from({ length: 42 }, (_, i) => {
        const angle = i * TAU / 42;
        return at(x + Math.cos(angle) * rx, y, z + Math.sin(angle) * rz);
      });
    }

    function stadium() {
      const sky = ground.createLinearGradient(0, 0, 0, h * .62);
      sky.addColorStop(0, "#111924");
      sky.addColorStop(.63, "#293a47");
      sky.addColorStop(1, "#667b77");
      ground.fillStyle = sky;
      ground.fillRect(0, 0, w, h);

      for (let i = 0; i < 112; i++) {
        const x = (i * 157.7 + i * i * 2.03) % w;
        const y = (i * 22.37) % (h * .33);
        ground.fillStyle = i % 5 === 0 ? "#dce0bb61" : "#bdd0c42c";
        ground.fillRect(x, y, i % 5 === 0 ? 1.2 : .8, 1);
      }

      const crest = h * .302;
      const standDepth = h * .15;
      const standTop = (x) => crest + (1 - Math.sin(x / w * Math.PI)) * h * .044;
      const roof = Array.from({ length: 65 }, (_, index) => {
        const x = index / 64 * w;
        return { x, y: standTop(x) };
      });
      shape(ground, [...roof, { x:w, y:h * .53 }, { x:0, y:h * .53 }], "#242e2f");
      shape(ground, roof, null, "#758177", 2);
      for (let row = 0; row < 12; row++) {
        for (let x = 0; x < w; x += 4) {
          const sample = (x * 17 + row * 23 + Math.floor(x / 11) * 7) % 31;
          const y = standTop(x) + 5 + row * standDepth / 12;
          const aisle = Math.abs(((x / w + .07) * 6) % 1 - .5) < .032;
          if (aisle) {
            ground.fillStyle = "#717873";
            ground.fillRect(x, y, 4, 1);
          } else if (sample % 5) {
            const crowd = ["#6d776a","#414c46","#576158","#a9a17a","#7a806e","#455b59","#835d4d"];
            ground.fillStyle = crowd[sample % crowd.length];
            ground.fillRect(x + sample % 3 * .5, y + sample % 4 * .5, 1 + sample % 3, 1.7);
          }
        }
      }

      for (const [ratio, size] of [[.075,.7],[.27,.98],[.73,.98],[.925,.7]]) {
        const x = w * ratio;
        const y = h * (.125 + (1 - size) * .20);
        const width = Math.max(16, h * .116 * size);
        const height = Math.max(7, h * .044 * size);
        const glow = ground.createRadialGradient(x,y+height/2,1,x,y+height/2,width*1.85);
        glow.addColorStop(0,"#e9e6b95c");
        glow.addColorStop(1,"#e9e6b900");
        ground.fillStyle = glow;
        ground.fillRect(x-width*2,y-width*2,width*4,width*4);
        ground.fillStyle = "#5d6760";
        ground.fillRect(x - 1, y+height, Math.max(2,h*.007), standTop(x)+standDepth-y-height);
        ground.fillStyle = "#343d3a";
        ground.fillRect(x-width/2, y, width, height);
        for (let col=0; col<6; col++) {
          for (let row=0; row<2; row++) {
            ground.fillStyle = row ? "#e9e8c6" : "#fff8d4";
            ground.fillRect(x-width*.45+col*width*.155,y+height*.14+row*height*.39,width*.12,height*.29);
          }
        }
      }
    }

    function field() {
      const back = role === "pitch" ? -17 : 78;
      const barrier = at(0, 0, back);
      const barrierScreen = project(barrier);
      const borderY = clamp(barrierScreen?.y ?? h * .47, h * .411, h * .52);
      ground.fillStyle = "#345c3e";
      ground.fillRect(0, borderY, w, h - borderY);
      ground.fillStyle = "#283c32";
      ground.fillRect(0, borderY - 20, w, 20);
      ground.fillStyle = "#dac9a7";
      ground.fillRect(0, borderY - 21, w, 2);
      const wallPanel = Math.max(22, w / 21);
      for (let panel = wallPanel / 2; panel < w; panel += wallPanel) {
        ground.fillStyle = "#1e3028";
        ground.fillRect(panel, borderY - 19, 1, 19);
        ground.fillStyle = "#364c3d";
        ground.fillRect(panel + 1, borderY - 17, wallPanel - 2, 1);
      }
      for (let x = -200; x < 200; x += 4.5) {
        groundBox(x, x + 4.5, role === "pitch" ? -19 : -17, role === "pitch" ? 47 : 94, grass[Math.abs(Math.round(x / 4.5)) % grass.length]);
      }

      world(ground, [at(-20, .015, 20), at(0, .015, -7), at(20, .015, 20), at(0, .015, 42)], "#a7745b");
      world(ground, [at(-14, .025, 19), at(0, .025, 4), at(14, .025, 19), at(0, .025, 34)], "#406948");
      world(ground, arc(0, 0, 4.9, 4.1, .039), "#b18264");
      world(ground, arc(0, 0, 4.45, 3.64, .04), "#a37156");
      world(ground, arc(0, 18.45, 3.15, 2.5, .043), "#98664f");
      world(ground, arc(0, 18.45, 2.87, 2.23, .047), "#ad7b5e");
      world(ground, arc(0, 18.55, 2.17, 1.65, .049), "#b38466");

      for (const side of [-1, 1]) {
        world(ground, [at(side * .20,.06,0),at(side * .32,.06,0),at(side * 62,.06,70),at(side * 61.65,.06,70)], "#d4dccc");
        const x = side * 1.09;
        groundBox(x-.54, x-.49, -1.04, 1.08, "#ede1c8", .06);
        groundBox(x+.49, x+.54, -1.04, 1.08, "#ede1c8", .06);
        groundBox(x-.54, x+.54, 1.04, 1.09, "#ede1c8", .06);
        groundBox(x-.54, x+.54, -1.09, -1.04, "#ede1c8", .06);
      }
      for (const [x,z] of [[-16.8,18.85],[16.8,18.85],[0,37.6]]) {
        world(ground, [at(x-.35,.07,z),at(x,.07,z+.35),at(x+.35,.07,z),at(x,.07,z-.35)], "#f4e9cf");
      }
      const shade = ground.createLinearGradient(0, borderY, 0, h);
      shade.addColorStop(0, "#e8e2af14");
      shade.addColorStop(.68, "#161b0e00");
      shade.addColorStop(1, "#171e1370");
      ground.fillStyle = shade;
      ground.fillRect(0,borderY,w,h-borderY);
      for (let i = 0; i < 9200; i++) {
        const x = (i * 17.373 + i * i * .026) % w;
        const y = borderY + (i * 27.39 + i * i * .018) % (h-borderY);
        ground.fillStyle = i % 3 ? "#f2edd011" : "#1b1a131c";
        ground.fillRect(x,y,1 + (y-borderY) / h * 1.7, .7);
      }
      groundBox(-.34,.34,18.71,18.87,"#ede4cc",.08);
      world(ground, [at(-.27,.08,.22),at(.27,.08,.22),at(.27,.08,-.13),at(0,.08,-.37),at(-.27,.08,-.13)], "#ffedcd");
    }

    function ellipse(ctx, x, y, width, height, fill, stroke) {
      ctx.beginPath();
      ctx.ellipse(x, y, width, height, 0, 0, TAU);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
    }

    function segment(ctx, a, b, color, width) {
      ctx.lineCap = "round";
      shape(ctx, [a,b], null, color, width);
    }

    function resize() {
      const width = canvas.clientWidth, height = canvas.clientHeight, pixelRatio = Math.min(devicePixelRatio || 1, 2);
      if (!width || !height || (width === w && height === h && pixelRatio === dpr)) return;
      w = width;
      h = height;
      dpr = pixelRatio;
      focal = Math.min(h * .93, w * .90);
      court.width = canvas.width = Math.round(w * dpr);
      court.height = canvas.height = Math.round(h * dpr);
      ground.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      stadium();
      field();
    }

    function player(uniform, pose) {
      const projected = Object.fromEntries(Object.entries(pose).map(([key, point]) => [key, project(point)]));
      if (Object.values(projected).some(point => !point)) return;
      const { groundPoint, hip, shoulder, head, frontKnee, frontFoot, backKnee, backFoot,
        gloveElbow, glove, throwElbow, hand, barrel } = projected;
      const ctx = context;
      const size = groundPoint.scale * 1.17;
      const boot = "#252827", pants = "#dfddd1", shade = "#9c9c95", skin = "#c48b6a";

      const hipSide = (direction) => ({ x:hip.x+direction*size*.175, y:hip.y });
      const shoulderSide = (direction) => ({ x:shoulder.x+direction*size*.235, y:shoulder.y });
      ellipse(ctx, groundPoint.x+size*.10, groundPoint.y+size*.04, size*.62, size*.12, "#171d1955");
      for (const [side, knee, foot, color] of [[-1, backKnee, backFoot, shade], [1, frontKnee, frontFoot, pants]]) {
        segment(ctx,hipSide(side),knee,color,size*.23);
        segment(ctx,knee,foot,color,size*.17);
        segment(ctx,foot,{ x:foot.x+size*.13,y:foot.y },boot,size*.13);
      }
      const armSide = role === "bat" ? -1 : 1;
      segment(ctx,shoulderSide(-armSide),gloveElbow,uniform.dark,size*.16);
      segment(ctx,gloveElbow,glove,skin,size*.12);
      shape(ctx,[shoulderSide(-1),shoulderSide(1),hipSide(1),hipSide(-1)],uniform.top);
      shape(ctx,[shoulderSide(-1),shoulder,{ x:hip.x-size*.08,y:hip.y },hipSide(-1)],uniform.dark);
      segment(ctx,hipSide(-1),hipSide(1),uniform.peak,size*.06);
      if (barrel) {
        segment(ctx,hand,barrel,"#654531",size*.098);
        const handle = { x:blend(hand.x,barrel.x,.36), y:blend(hand.y,barrel.y,.36) };
        segment(ctx,handle,barrel,"#d8ac74",size*.076);
      } else {
        ellipse(ctx,glove.x,glove.y,size*.14,size*.105,"#805b41");
      }
      segment(ctx,shoulderSide(armSide),throwElbow,uniform.top,size*.17);
      segment(ctx,throwElbow,hand,skin,size*.108);
      ellipse(ctx,hand.x,hand.y,size*.069,size*.078,skin);
      ellipse(ctx,head.x,head.y,size*.17,size*.197,skin);
      ellipse(ctx,head.x,head.y-size*.105,size*.197,size*.107,uniform.hat);
      segment(ctx,{ x:head.x-size*.15,y:head.y-size*.07 },{ x:head.x+size*.22,y:head.y-size*.07 },uniform.peak,size*.053);
      ellipse(ctx,head.x+size*.055,head.y-size*.12,size*.03,size*.033,uniform.trim);
    }

    function pitcher(phase) {
      const [lift, step, drive, lean] = samplePose(phase, [
        [0, 0, 0, 0, 0], [.30, .63, .04, -.10, -.11], [.66, .24, .81, .17, .06],
        [1, 0, 1, .48, .16], [1.30, 0, 1, .70, .29], [1.63, 0, .92, .61, .16], [2, 0, .79, .51, 0],
      ]);
      const [hx, hy, hz, ex, ey, ez] = samplePose(phase, [
        [0, .11, 1.23, 18.04, .43, 1.14, 18.40],
        [.30, -.11, 1.47, 18.21, .31, 1.31, 18.60],
        [.63, .76, 1.46, 18.91, .48, 1.36, 18.66],
        [.80, .51, 2.13, 18.71, .51, 1.68, 18.48],
        [1, pitchRelease.x, pitchRelease.y, pitchRelease.z, .40, 1.75, 17.92],
        [1.24, -.34, 1.09, 17.36, .11, 1.44, 17.68],
        [1.55, -.46, .77, 17.81, -.03, 1.16, 17.86],
        [2, .16, 1.05, 18.03, .38, 1.19, 18.14],
      ]);
      const backLift = .42 * Math.sin(Math.PI * clamp((phase - 1) / .92, 0, 1));
      const z = 18.58 - drive;
      player(pitchColor, {
        groundPoint: at(0,0,z), hip: at(-.02,.87-lean*.22,z),
        shoulder: at(-lean*.32,1.47-lean,z-lean*.75), head: at(-lean*.52,1.78-lean,z-lean*1.5),
        frontKnee: at(-.23,.46+lift*.83,18.41-step*.71),
        frontFoot: at(-.26,.08+lift*.54,18.36-step*.94),
        backKnee: at(.25,.47+backLift*.43,18.61-backLift*.83),
        backFoot: at(.28,.08+backLift,18.82-backLift*.67),
        gloveElbow: at(-.36,1.32-lean,z-.22),
        glove: at(-.26-.14*step,1.21+lift*.39-lean,z-.43-.34*step),
        throwElbow: at(ex,ey,ez), hand: at(hx,hy,hz),
      });
    }

    function batter(frame) {
      const [shift, turn, gx, gy, gz, bx, by, bz] = samplePose(frame.swing, [
        [0, 0, 0, -1.61,1.38,-.10, -1.94,2.08,-.35],
        [35, -.06, -.16, -1.71,1.47,-.12, -2.15,2.07,-.54],
        [72, .06, .10, -1.39,1.44,.20, -1.46,1.75,.70],
        [100, .19, .48, -1.01,1.35,.24, -.17,1.36,.12],
        [184, .26, .68, -1.02,1.47,.46, -.94,1.50,1.29],
        [302, .22, .75, -1.12,1.72,.42, -1.21,2.34,.65],
        [433, .10, .48, -1.43,1.32,.32, -1.55,1.13,1.16],
        [620, 0, 0, -1.61,1.38,-.10, -1.94,2.08,-.35],
      ]);
      const target = frame.swingPoint;
      const timing = smooth(1 - clamp(Math.abs(frame.swing - frame.impact) / 56, 0, 1));
      const x = -1.40 + shift;
      const move = timing && target ? .34 * timing * target.x : 0;
      const hand = at(gx + move, blend(gy,target?.y ?? gy,timing*.66),gz);
      const barrel = at(blend(bx,target?.x ?? bx,timing),blend(by,target?.y ?? by,timing),blend(bz,target?.z ?? bz,timing));
      player(batColor, {
        groundPoint: at(x,0,.31), hip: at(x,.81,.29),
        shoulder: at(x+.09*turn,1.39,.32+.09*turn), head: at(x+.15*turn,1.70,.30),
        frontKnee: at(-1.12,.44,.51+.26*shift), frontFoot: at(-1.09,.07,.66+.39*shift),
        backKnee: at(-1.62,.42,.14+.17*turn), backFoot: at(-1.70,.07,.02+.16*turn),
        gloveElbow: at(hand.x-.30,hand.y-.18,hand.z+.13), glove: at(hand.x-.07,hand.y-.06,hand.z+.04),
        throwElbow: at(hand.x-.17,hand.y-.24,hand.z-.15), hand, barrel,
      });
    }

    function strikeZone(aim, showAim, live, replay) {
      const ctx = context;
      const half = 1.07, high = 2.13, low = .54;
      const zone = [at(-half,high,0), at(half,high,0), at(half,low,0), at(-half,low,0)].map(project);
      if (zone.some(p => !p)) return;
      if (role === "bat" && !live && !replay) {
        zone.forEach((point,index) => {
          for (const adjacent of [zone[(index+1)%4], zone[(index+3)%4]]) {
            const end = { x:point.x+(adjacent.x-point.x)*.17, y:point.y+(adjacent.y-point.y)*.17 };
            segment(ctx,point,end,"#f4e7d48f",1.4);
          }
        });
      } else {
        shape(ctx, [...zone, zone[0]], live ? "#f1e1ca25" : "#1a1c131a", live ? "#f4e8d6" : "#e5ddc9c4", live ? 2 : 1.2);
      }
      if ((role === "pitch" && showAim) || replay) {
        const p = project(at(aim.x, aim.y, 0));
        if (!p) return;
        const radius = clamp(p.scale * .44, 6, 14);
        const color = replay ? "#e9a693" : "#f4e8d6";
        ellipse(ctx,p.x,p.y,radius,radius,null,color);
        segment(ctx,{x:p.x-radius-3,y:p.y},{x:p.x-3,y:p.y},color,1);
        segment(ctx,{x:p.x+3,y:p.y},{x:p.x+radius+3,y:p.y},color,1);
        segment(ctx,{x:p.x,y:p.y-radius-3},{x:p.x,y:p.y-3},color,1);
        segment(ctx,{x:p.x,y:p.y+3},{x:p.x,y:p.y+radius+3},color,1);
      }
    }

    function baseball(x, y, size, spin) {
      const ctx = context;
      ctx.save();
      ctx.translate(x,y);
      const shade = ctx.createRadialGradient(-size*.27,-size*.30,size*.10,0,0,size);
      shade.addColorStop(0,"#fffef3");
      shade.addColorStop(.67,"#f1e8d8");
      shade.addColorStop(1,"#ac9986");
      ellipse(ctx,0,0,size,size,shade);
      if (size >= 3.5) {
        ctx.rotate(spin);
        ctx.lineWidth = Math.max(.62,size*.085);
        ctx.strokeStyle = "#a44742";
        for (const side of [-1,1]) {
          ctx.beginPath();
          ctx.moveTo(side*size*.62,-size*.74);
          ctx.quadraticCurveTo(side*size*.06,0,side*size*.62,size*.74);
          ctx.stroke();
          if (size < 7) continue;
          for (let i = -2; i <= 2; i++) {
            const x = side*size*(.34 + i*i*.055), y = i*size*.23;
            segment(ctx,{ x:x-size*.14,y:y-size*.055 },{ x:x+size*.13,y:y+size*.057 },"#994a44",size*.065);
          }
        }
      }
      ctx.restore();
    }

    function ballAt(point, trail, replay, spin) {
      const ctx = context;
      for (let i = 1; i < trail.length; i++) {
        const previous = project(trail[i-1]), next = project(trail[i]);
        const opacity = i / trail.length;
        if (previous && next) {
          segment(ctx,previous,next,replay ? `rgba(250,199,166,${opacity*.8})` : `rgba(241,225,205,${opacity*.28})`,clamp(next.scale*.032,.6,2.5));
        }
      }
      if (!point) return;
      const p = project(point);
      if (!p) return;
      baseball(p.x,p.y,clamp(p.scale*.105,2,13),spin);
    }

    function gearShape(points, fill, stroke = "#1a1714", width = 1.6) {
      const ctx = context;
      ctx.beginPath();
      ctx.moveTo(...points[0]);
      for (const point of points.slice(1)) {
        if (point.length === 6) ctx.bezierCurveTo(...point);
        else ctx.lineTo(...point);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (width) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }

    function pitchGear(frame) {
      const ctx = context;
      const scale = Math.min(w*.32,h*.44);
      const [gloveX, gloveY, gloveAngle, handX, handY, handAngle, handDepth, releaseWeight] = samplePose(frame.pitch, [
        [0, .19,1.03,-.10, .83,.91,0,.74,0],
        [.20, .32,.94,-.10, .69,.81,-.15,.71,0],
        [.45, .45,.90,.19, .60,.72,-.45,.72,0],
        [.68, .39,.83,.31, .97,.69,-.63,.81,0],
        [.85, .26,.90,.11, .98,.36,-.42,.79,.20],
        [1, .15,1.01,-.36, .81,.24,.15,.56,1],
        [1.20, .11,1.08,-.52, .61,.55,.77,.64,.17],
        [1.46, .16,1.09,-.40, .37,.83,1.07,.79,0],
        [1.70, .19,1.08,-.19, .33,1.04,.86,.78,0],
        [2, .19,1.03,-.10, .39,1.25,.45,.60,0],
      ]);
      ctx.save();
      ctx.translate(w*gloveX,h*gloveY);
      ctx.rotate(gloveAngle);
      ctx.scale(scale / 100, scale / 100);
      const leather = ctx.createLinearGradient(-39,-69,36,22);
      leather.addColorStop(0,"#bf885b");
      leather.addColorStop(.47,"#815335");
      leather.addColorStop(1,"#422c21");
      gearShape([[-45,26],[-23,-8],[-8,-43],[15,-34],[13,1],[4,25]],"#cbbf85");
      gearShape([[-30,-18],[-51,-34,-48,-54,-36,-68],[-24,-88,-18,-83,-15,-74],[-5,-103,4,-108,12,-94],[20,-104,31,-98,32,-81],[49,-87,54,-70,43,-53],[51,-56,62,-51,56,-40],[51,-20,36,-14,25,-11],[14,9,-9,14,-30,-18]],leather);
      gearShape([[-27,-37],[-11,-62],[8,-71],[27,-62],[39,-44],[20,-24],[-1,-19]],"#533628","#aa774f");
      gearShape([[-33,-60],[-21,-72],[-15,-67],[-23,-49]],"#b77f53");
      gearShape([[-6,-86],[4,-95],[11,-86],[6,-68]],"#b77f53");
      gearShape([[16,-85],[26,-91],[30,-81],[23,-65]],"#af774d");
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = "#e3b380";
      ctx.setLineDash([3,4]);
      ctx.beginPath();
      ctx.moveTo(-29,-43);
      ctx.quadraticCurveTo(-33,-26,-12,-18);
      ctx.quadraticCurveTo(18,-8,43,-38);
      ctx.stroke();
      ctx.restore();

      const release = project(pitchRelease);
      const x = blend(w*handX,release.x,releaseWeight);
      const y = blend(h*handY,release.y,releaseWeight);
      const unit = scale * handDepth / 115;
      const wrist = { x:x-34*unit*Math.sin(handAngle), y:y+34*unit*Math.cos(handAngle) };
      const elbow = { x:Math.max(w*.73,wrist.x+scale*.24), y:Math.min(h*1.17,wrist.y+scale*.43) };
      const shoulder = { x:w*1.10, y:h*1.15 };
      segment(ctx,shoulder,elbow, "#3b594c",scale*.26);
      segment(ctx,shoulder,elbow, "#b8b4a0",scale*.194);
      segment(ctx,elbow,wrist,"#6b4b3b",scale*.14);
      segment(ctx,elbow,wrist,"#b67c58",scale*.101);

      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(handAngle);
      ctx.scale(unit,unit);
      ctx.translate(-3,68);
      gearShape([[-13,-25],[-26,-42,-27,-62,-13,-62],[-13,-81,13,-89,23,-73],[36,-75,38,-54,30,-44],[25,-28,6,-21,-13,-25]],"#b57b58");
      if (!frame.released) {
        const releaseSize = clamp(release.scale*.105,2,13);
        baseball(3,-68,blend(19,releaseSize/unit,releaseWeight),0);
        gearShape([[12,-55],[17,-70,20,-76,25,-70],[29,-65,28,-50,23,-44],[14,-44]],"#d2966d");
      } else {
        gearShape([[11,-46],[21,-54],[36,-78],[43,-76],[33,-52],[27,-39],[15,-37]],"#ca8d65");
        gearShape([[-8,-60],[-5,-77],[-7,-97],[1,-99],[9,-80],[7,-64]],"#c38b66");
        gearShape([[4,-64],[9,-92],[15,-103],[21,-99],[20,-85],[15,-63]],"#c98d66");
      }
      ctx.restore();
    }

    function batGear(frame) {
      const ctx = context;
      const scale = Math.min(w*.60,h*.85);
      const [gx, gy, angle, reach] = samplePose(frame.swing, [
        [0, .75,1.015,.32,1], [34, .81,.99,.58,1.05], [70, .73,.84,-.40,.94],
        [100, .56,.74,-1.27,.88], [166, .43,.62,-1.90,.87], [285, .30,.58,-1.17,.85],
        [407, .25,.94,-.75,.93], [509, .37,1.22,.35,.91], [620, .75,1.015,.32,1],
      ]);
      const unit = scale * reach / 175;
      const impact = frame.swingPoint ? project(frame.swingPoint) : null;
      const anchor = impact ? smooth(1 - clamp(Math.abs(frame.swing - frame.impact) / 69,0,1)) : 0;
      const x = anchor ? blend(w*gx,impact.x-Math.sin(angle)*unit*138,anchor) : w*gx;
      const y = anchor ? blend(h*gy,impact.y+Math.cos(angle)*unit*138,anchor) : h*gy;
      const left = { x:x-unit*5, y:y+unit*12 };
      const right = { x:x+unit*13, y:y+unit*22 };
      const leadElbow = { x:blend(w*.43,left.x,.49),y:blend(h*1.08,left.y,.40) };
      const rearElbow = { x:blend(w*1.05,right.x,.42),y:blend(h*1.08,right.y,.39) };
      segment(ctx,{ x:w*.42,y:h*1.12 },leadElbow,"#6b332c",scale*.16);
      segment(ctx,leadElbow,left,"#b37555",scale*.116);
      segment(ctx,{ x:w*1.08,y:h*1.07 },rearElbow,"#945147",scale*.17);
      segment(ctx,rearElbow,right,"#c18663",scale*.118);

      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(angle);
      ctx.scale(unit,unit);
      const wood = ctx.createLinearGradient(-15,0,15,0);
      wood.addColorStop(0,"#8a4e27");
      wood.addColorStop(.41,"#f1bc71");
      wood.addColorStop(.73,"#d48d47");
      wood.addColorStop(1,"#7b4329");
      gearShape([[-8,16],[-7,-22],[-10,-67],[-18,-128],[-20,-151,-16,-162,-3,-163],[13,-165,17,-157,17,-144],[16,-105],[10,-70],[7,-26],[8,16]],wood,"#52321f",1.75);
      ctx.strokeStyle = "#f6c17d73";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-11,-145);
      ctx.bezierCurveTo(-9,-115,0,-92,-1,-71);
      ctx.stroke();
      gearShape([[-8,-32],[7,-32],[7,17],[11,22],[-11,22],[-8,16]],"#342b25");
      for(let i=0;i<9;i++) {
        segment(ctx,{x:-7,y:-26+i*4},{x:7,y:-29+i*4},"#625344",1);
      }
      gearShape([[-14,5],[-17,-5],[-12,-17],[-4,-22],[11,-19],[16,-14],[12,-5],[9,6],[2,14],[-8,16]],"#eee6cd");
      gearShape([[-12,7],[-3,-1],[12,-3],[16,3],[15,12],[6,23],[-4,26],[-13,21]],"#ddd6bc");
      segment(ctx,{x:-11,y:14},{x:2,y:6},"#7c4140",2);
      segment(ctx,{x:-8,y:19},{x:5,y:12},"#7c4140",2);
      ctx.restore();
    }

    function draw(frame) {
      resize();
      if (!w || !h) return;
      context.drawImage(court, 0, 0, w, h);
      if (role === "pitch") {
        batter(frame);
      } else {
        pitcher(frame.pitch);
      }
      strikeZone(frame.aim,frame.showAim,frame.live,frame.replay);
      if (role === "pitch") pitchGear(frame);
      else batGear(frame);
      ballAt(frame.ball,frame.trail,frame.replay,frame.ballSpin);
    }

    return { draw, aimAt };
  }

  return { makeView, pitchRelease };
})();
