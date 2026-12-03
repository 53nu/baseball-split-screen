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
    const span = b[0] - a[0];
    const progress = (time - a[0]) / span;
    const squared = progress * progress;
    const cubed = squared * progress;
    const before = poses[next - 2], after = poses[next + 1];
    const tangent = (left, right) => left * right > 0 ? 2 * left * right / (left + right) : 0;
    return a.slice(1).map((value, index) => {
      const column = index + 1;
      const end = b[column];
      const slope = (end - value) / span;
      const entry = before ? tangent((value - before[column]) / (a[0] - before[0]), slope) * span : 0;
      const exit = after ? tangent(slope, (after[column] - end) / (after[0] - b[0])) * span : 0;
      return value + (end - value) * (3 * squared - 2 * cubed)
        + entry * (cubed - 2 * squared + progress) + exit * (cubed - squared);
    });
  }
  const minus = (a, b) => at(a.x - b.x, a.y - b.y, a.z - b.z);
  const offset = (point, vector, length) => at(point.x + vector.x * length, point.y + vector.y * length, point.z + vector.z * length);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const cross = (a, b) => at(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const norm = (v) => {
    const length = Math.hypot(v.x, v.y, v.z);
    return at(v.x / length, v.y / length, v.z / length);
  };
  const radians = degrees => degrees * Math.PI / 180;
  const batTrack = [
    // Milliseconds, weight shift, torso turn, grip x/y/z, bat yaw, elevation.
    [0,    0,    0,   1.02, 1.50,  .10,  -34, 50],
    [35,  -.06, -.18, 1.09, 1.55,  .02,  -48, 50],
    [70,   .07,  .29, 1.08, 1.44,  .02, -130, 16],
    [100,  .19,  .60,  .91, 1.35,  .18, -185,  3],
    [146,  .25,  .73,  .94, 1.39,  .50, -224, 11],
    [204,  .25,  .77, 1.12, 1.49,  .58, -255, 28],
    [290,  .22,  .76, 1.27, 1.62,  .56, -288, 53],
    [415,  .12,  .40, 1.38, 1.56,  .32, -280, 77],
    [530,  .02,  .12, 1.19, 1.46,  .02,  -61, 72],
    [620,  0,    0,   1.02, 1.50,  .10,  -34, 50],
  ];

  function elbowFor(shoulder, hand, bend) {
    const reach = minus(hand,shoulder);
    const length = Math.hypot(reach.x,reach.y,reach.z);
    if (length < .04) return offset(shoulder,norm(bend),.30);
    const axis = norm(reach);
    const fraction = .50;
    const joint = offset(shoulder,axis,length*fraction);
    const bendDirection = minus(bend,offset(at(0,0,0),axis,dot(bend,axis)));
    const bendLength = Math.hypot(bendDirection.x,bendDirection.y,bendDirection.z);
    const lift = Math.sqrt(Math.max(0,.33**2-(length*fraction)**2));
    return bendLength > .05 ? offset(joint,norm(bendDirection),lift) : joint;
  }

  function batterPose(frame) {
    const [shift, turn, x, y, z, azimuth, elevation] = samplePose(frame.swing, batTrack);
    const yaw = radians(azimuth), tilt = radians(elevation);
    const base = at(Math.cos(yaw)*Math.cos(tilt), Math.sin(tilt), Math.sin(yaw)*Math.cos(tilt));
    let grip = at(x,y,z);
    let direction = base;
    if (frame.swingPoint) {
      const strength = smooth(1 - clamp(Math.abs(frame.swing-frame.impact)/52,0,1));
      const reach = minus(frame.swingPoint,grip);
      if (strength && Math.hypot(reach.x,reach.y,reach.z) > .07) {
        const target = offset(frame.swingPoint,norm(reach),-.72);
        grip = at(x+clamp(target.x-x,-.38,.40)*strength,
          y+clamp(target.y-y,-.28,.30)*strength,z+clamp(target.z-z,-.38,.42)*strength);
        const aimed = norm(minus(frame.swingPoint,grip));
        const mixed = at(blend(base.x,aimed.x,strength),blend(base.y,aimed.y,strength),blend(base.z,aimed.z,strength));
        if (Math.hypot(mixed.x,mixed.y,mixed.z) > .05) direction = norm(mixed);
      }
    }
    const bodyX = 1.40-shift;
    const bodyZ = .31+shift*.48;
    const angle = -.38+turn*1.82;
    const across = at(Math.sin(angle),0,Math.cos(angle));
    const shoulder = at(bodyX-.07*turn,1.42,bodyZ+.06);
    const rearShoulder = offset(shoulder,across,-.24);
    const leadShoulder = offset(shoulder,across,.24);
    const leftHand = offset(grip,direction,-.061);
    const rightHand = offset(grip,direction,.061);
    const leftElbow = elbowFor(leadShoulder,leftHand,at(-.49,-1,.24));
    const rightElbow = elbowFor(rearShoulder,rightHand,at(.65,-.43,-.52));
    return {
      shift, turn, bodyX, bodyZ, shoulder, grip, barrel: offset(grip,direction,.84),
      leftHand, rightHand, leadShoulder, rearShoulder, leftElbow, rightElbow,
    };
  }

  const axes = {
    pitch: [at(1.69, 2.13, 22.18), at(0, 1.10, 3.5)],
    bat: [at(.68, 1.49, -2.35), at(.12, .46, 9.6)],
  };
  const grass = ["#3f6c44", "#345d3c"];
  const batColor = { top: "#b65b4f", dark: "#672f2d", trim: "#f1dbbf", hat: "#853c38", peak: "#431f22" };
  const skin = { light: "#c48b6a", dark: "#98654e" };
  const mittColor = { light: "#a5744f", dark: "#644736", seam: "#c69b71" };
  const wood = { light: "#d8ac74", dark: "#926847", grip: "#44362d" };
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

    function along(a, b, amount) {
      return { x: blend(a.x,b.x,amount), y: blend(a.y,b.y,amount) };
    }

    function tapered(a, b, from, to, light, dark) {
      const distance = Math.hypot(b.x-a.x,b.y-a.y);
      if (distance < .05) return;
      const normal = { x: (a.y-b.y)/distance, y: (b.x-a.x)/distance };
      const edge = (point, width) => ({ x: point.x + normal.x*width, y: point.y + normal.y*width });
      const corners = [edge(a,-from),edge(b,-to),edge(b,to),edge(a,from)];
      shape(context,corners,light);
      shape(context,[a,b,corners[2],corners[3]],dark);
    }

    function arm(shoulder, elbow, wrist, width, uniform) {
      const cuff = along(shoulder,elbow,.76);
      tapered(shoulder,cuff,width*1.08,width*.85,uniform.top,uniform.dark);
      tapered(cuff,elbow,width*.85,width*.72,skin.light,skin.dark);
      ellipse(context,elbow.x,elbow.y,width*.71,width*.71,skin.light);
      tapered(elbow,wrist,width*.73,width*.49,skin.light,skin.dark);
    }

    function mitt(center, radius, angle) {
      const ctx = context;
      const points = [
        [-.48,.66],[-.81,.40],[-.96,-.01],[-.94,-.43],[-.77,-.62],[-.67,-.59],
        [-.56,-.87],[-.34,-.97],[-.14,-.87],[.02,-.98],[.25,-.94],[.46,-.70],
        [.55,-.38],[.78,-.52],[.97,-.32],[.95,.09],[.64,.47],[.20,.71],
      ];
      const point = (x,y) => ({ x:x*radius, y:y*radius });
      ctx.save();
      ctx.translate(center.x,center.y);
      ctx.rotate(angle);
      shape(ctx,points.map(([x,y]) => point(x,y)),mittColor.light);
      shape(ctx,[point(-.65,-.43),point(-.32,-.68),point(.13,-.61),point(.44,-.28),
        point(.64,.06),point(.31,.37),point(-.24,.45),point(-.61,.25)],mittColor.dark);
      if (radius >= 6) {
        for (const [a,b] of [[[-.73,-.50],[-.55,-.31]],[[-.36,-.81],[-.24,-.56]],[[.11,-.82],[.17,-.55]],[[.77,-.29],[.57,-.16]]]) {
          segment(ctx,point(...a),point(...b),mittColor.seam,Math.max(.7,radius*.055));
        }
      }
      ctx.restore();
    }

    function batShape(grip, tip, width) {
      const knob = along(grip,tip,-.12);
      const barrel = along(grip,tip,.38);
      const end = along(grip,tip,.93);
      tapered(knob,barrel,width*.32,width*.49,wood.grip,wood.dark);
      tapered(barrel,end,width*.49,width,wood.light,wood.dark);
      tapered(end,tip,width,width*.68,wood.light,wood.dark);
    }

    function jersey(top, hip, left, right, uniform) {
      const across = norm(minus(right,left));
      const forward = at(-across.z,0,across.x);
      const ring = (center, width, depth) => [
        offset(offset(center,across,-width),forward,-depth),
        offset(offset(center,across,width),forward,-depth),
        offset(offset(center,across,width),forward,depth),
        offset(offset(center,across,-width),forward,depth),
      ];
      const upper = ring(top,.266,.113);
      const lower = ring(hip,.175,.122);
      const faces = upper.map((a,i) => {
        const j = (i+1)%4;
        return { points:[a,upper[j],lower[j],lower[i]], color:i%2 ? uniform.dark : uniform.top };
      });
      faces.push({ points:upper, color:uniform.top });
      faces.sort((a,b) => b.points.reduce((sum,p) => sum+camera(p).z,0) - a.points.reduce((sum,p) => sum+camera(p).z,0));
      for (const face of faces) {
        const points = face.points.map(project);
        if (points.every(Boolean)) shape(context,points,face.color);
      }
    }

    function player(uniform, pose) {
      const projected = Object.fromEntries(Object.entries(pose).map(([key, point]) => [key, project(point)]));
      if (Object.values(projected).some(point => !point)) return;
      const { groundPoint, head, frontKnee, frontFoot, backKnee, backFoot, gloveElbow, glove,
        throwElbow, hand, barrel, grip, leadShoulder, rearShoulder, look } = projected;
      const ctx = context;
      const size = groundPoint.scale;
      const boot = "#252827", pants = "#dfddd1", shade = "#a8a89c";
      ellipse(ctx,groundPoint.x+size*.09,groundPoint.y,size*.37,size*.081,"#171d1940");
      for (const foot of [pose.frontFoot,pose.backFoot]) {
        const contact = project(at(foot.x,.031,foot.z));
        const opacity = .46 * (1-clamp((foot.y-.08)/.34,0,1));
        ellipse(ctx,contact.x+size*.021,contact.y,size*.088,size*.031,`rgba(23,29,25,${opacity})`);
      }
      const across = norm(minus(pose.leadShoulder,pose.rearShoulder));
      const backHip = project(offset(pose.hip,across,-.12));
      const frontHip = project(offset(pose.hip,across,.12));
      for (const [upper,knee,foot,color] of [[backHip,backKnee,backFoot,shade],[frontHip,frontKnee,frontFoot,pants]]) {
        const cuff = { x:foot.x,y:foot.y-size*.061 };
        tapered(upper,knee,size*.115,size*.092,color,shade);
        ellipse(ctx,knee.x,knee.y,size*.09,size*.087,color);
        tapered(knee,cuff,size*.09,size*.059,color,shade);
        segment(ctx,foot,{ x:foot.x+(look.x-head.x)*.68,y:foot.y-size*.004 },boot,size*.10);
      }

      function glovedArm() {
        arm(leadShoulder,gloveElbow,glove,size*.093,uniform);
        if (!barrel) mitt(glove,size*.15,.16);
      }

      function otherArm() {
        arm(rearShoulder,throwElbow,hand,size*.095,uniform);
        if (!barrel) ellipse(ctx,hand.x,hand.y,size*.051,size*.063,skin.light);
      }

      const rearNear = camera(pose.rearShoulder).z < camera(pose.leadShoulder).z;
      const nearArm = rearNear ? otherArm : glovedArm;
      (rearNear ? glovedArm : otherArm)();
      const neckTop = project(at(pose.head.x,pose.head.y-.10,pose.head.z));
      jersey(pose.shoulder,pose.hip,pose.leadShoulder,pose.rearShoulder,uniform);
      const collar = project(at(pose.shoulder.x,pose.shoulder.y+.005,pose.shoulder.z));
      ellipse(ctx,collar.x,collar.y,size*.087,size*.034,uniform.peak);
      tapered(collar,neckTop,size*.066,size*.060,skin.light,skin.dark);
      ellipse(ctx,head.x,head.y+size*.043,size*.113,size*.143,skin.dark);
      const face = along(head,look,.34);
      ellipse(ctx,face.x,face.y+size*.054,size*.084,size*.114,skin.light);
      ellipse(ctx,head.x,head.y-size*.040,size*.136,size*.113,uniform.hat);
      segment(ctx,{ x:head.x,y:head.y-size*.006 },{ x:look.x,y:look.y-size*.004 },uniform.peak,size*.052);
      if (barrel) {
        const guard = along(head,face,.28);
        shape(ctx,[
          {x:guard.x-size*.087,y:guard.y-size*.018},{x:guard.x+size*.008,y:guard.y-size*.009},
          {x:guard.x+size*.038,y:guard.y+size*.113},{x:guard.x-size*.061,y:guard.y+size*.120},
        ],uniform.hat);
      }
      nearArm();
      if (barrel) {
        batShape(grip,barrel,size*.043);
        ellipse(ctx,glove.x,glove.y,size*.052,size*.061,"#dcc9aa");
        ellipse(ctx,hand.x,hand.y,size*.053,size*.061,"#f1e5cc");
      }
    }

    function pitcherPose(phase) {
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
      const shoulder = at(-lean*.32,1.47-lean,z-lean*.75);
      const head = at(-lean*.52,1.78-lean,z-lean*1.5);
      return {
        groundPoint: at(0,0,z), hip: at(-.02,.87-lean*.22,z),
        shoulder, head, look: at(head.x,head.y,head.z-.22),
        frontKnee: at(-.23,.46+lift*.83,18.41-step*.71),
        frontFoot: at(-.26,.08+lift*.54,18.36-step*.94),
        backKnee: at(.25,.47+backLift*.43,18.61-backLift*.83),
        backFoot: at(.28,.08+backLift,18.82-backLift*.67),
        gloveElbow: at(-.36,1.32-lean,z-.22),
        glove: at(-.26-.14*step,1.21+lift*.39-lean,z-.43-.34*step),
        throwElbow: at(ex,ey,ez), hand: at(hx,hy,hz),
        leadShoulder: offset(shoulder,at(-1,0,-.16),.23),
        rearShoulder: offset(shoulder,at(1,0,.16),.23),
      };
    }

    function battingPlayer(frame) {
      const { shift, turn, bodyX, bodyZ, shoulder, grip, leftHand, rightHand, leftElbow, rightElbow, barrel, leadShoulder, rearShoulder } = batterPose(frame);
      const head = at(bodyX-.15*turn,1.70,bodyZ-.01);
      return {
        groundPoint: at(bodyX,0,bodyZ), hip: at(bodyX,.81,bodyZ-.02),
        shoulder, head, look: at(head.x-.08,head.y,head.z+.21),
        frontKnee: at(1.12,.44,.51+.26*shift), frontFoot: at(1.09,.07,.66+.39*shift),
        backKnee: at(1.62,.42,.14+.17*turn), backFoot: at(1.70,.07,.02+.16*turn),
        gloveElbow: leftElbow, glove: leftHand, throwElbow: rightElbow, hand: rightHand,
        grip, barrel, leadShoulder, rearShoulder,
      };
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

    function draw(frame) {
      resize();
      if (!w || !h) return;
      context.drawImage(court, 0, 0, w, h);
      const pitcher = pitcherPose(frame.pitch);
      const batter = battingPlayer(frame);
      const isPitch = role === "pitch";
      player(isPitch ? batColor : pitchColor,isPitch ? batter : pitcher);
      strikeZone(frame.aim,frame.showAim,frame.live,frame.replay);
      player(isPitch ? pitchColor : batColor,isPitch ? pitcher : batter);
      ballAt(frame.ball ?? (frame.released ? null : pitcher.hand),frame.trail,frame.replay,frame.ballSpin);
    }

    return { draw, aimAt };
  }

  return { makeView, pitchRelease };
})();
