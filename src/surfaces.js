import * as THREE from 'three'
import { detailTexture } from './detail.js'

// A surface code travels alongside the baked RGB on each triangle. This keeps
// a whole river section, including its buildings and runway, in one draw.
export const surface = {
  PLAIN: 0,
  SHORE: 1,
  GROUND: 2,
  WATER: 3,
  TRUNK: 4,
  FOLIAGE: 5,
  STRUCTURE: 6,
  PEAK: 7,
  DISTANT: 8,
}

const ground = `
  vec3 valley(vec3 p, float light) {
    vec4 broad = texture2D(detail, p.xz*.0029);
    vec4 fine = texture2D(detail, p.xz*.021);
    float brightness = .72 + .39*broad.b + .15*broad.r;
    if (kind == SHORE) return tint * (.35 + fine.a + .48*broad.r + .13*light) * brightness;

    float hue = smoothstep(.26,.78,broad.r*.68 + fine.r*.32 + (broad.b-.52)*.61);
    vec3 grass = mix(vec3(.045,.128,.062),vec3(.275,.312,.092),hue);
    grass = mix(grass,vec3(.061,.134,.071),smoothstep(5.,67.,p.y+(broad.g-.5)*56.));
    grass *= .57 + .74*light + (fine.a-.5)*.57 + (fine.g-.56)*.39 + (broad.r-.5)*.55;
    vec3 sand = vec3(.30,.242,.159)*(.36 + light*.76 + .74*fine.a);
    grass = mix(sand,grass,smoothstep(.5,3.2,p.y+fine.b-.5));

    // Project rock strata along the valley walls so steep faces don't stretch.
    vec2 wall = vec2(p.x*.7+p.z*.48,p.y*2.2+p.x*.48);
    vec2 uv = wall*.006 + broad.r*.035;
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    float slope = 1. - up;
    float cliff = smoothstep(.26,.67,.46*slope + .73*(broad.r-.46) + .49*(fine.g-.55)
                              + .63*smoothstep(rockLine-38.,rockLine+55.,p.y));
    // Even the brightest possible noise cannot make snow below this height.
    if (cliff == 0. && p.y < snowLine-64.) return mix(grass*brightness,tint,.075);
    vec4 strata = textureGrad(detail,uv,dx,dy);
    vec3 rock = mix(vec3(.074,.082,.090),vec3(.255,.241,.217),strata.g*.88+fine.g*.22);
    rock *= (.37 + light*.84)*(.24 + strata.a*.72 + .72*strata.r);
    float ice = smoothstep(snowLine-16.,snowLine+13.,
                           p.y + 54.*(strata.g-.52) + 44.*(broad.b-.5) - 62.*slope);
    vec3 snow = vec3(.42,.51,.61) + light*vec3(.64,.54,.41);
    return mix(mix(mix(grass,rock,cliff),snow,ice)*brightness,tint,.075);
  }

  vec3 river(vec3 p) {
    vec4 wave = texture2D(detail,p.xz*vec2(.049,.16));
    vec4 swell = texture2D(detail,p.xz*.0074);
    vec3 ray = normalize(cameraPosition-p);
    float rim = pow(1.-abs(ray.y),4.4);
    float shallows = smoothstep(.28,.66,tint.g);
    vec3 water = mix(vec3(.009,.095,.132),vec3(.026,.17,.178),shallows)*(.53+swell.b*.89);
    water = mix(water,vec3(.30,.498,.66),clamp(rim*.85+.04+(wave.a-.5)*.67,0.,1.));
    water += vec3(.085,.107,.108)*(swell.r-.5);
    return water + vec3(.62,.62,.54)*smoothstep(.625,.816,wave.a+.59*(swell.r-.5))*(.44+rim);
  }

  vec3 structure(vec3 p, vec3 n) {
    vec2 plane = p.xz + p.y*vec2(.95,.77);
    vec4 large = texture2D(detail,plane*.0087);
    vec4 chips = texture2D(detail,plane*.147);
    vec3 paint = tint*(.39+large.r*.54+chips.a*.53+large.a*.26);
    if (abs(n.y) <= .97) {
      float stripe = abs(fract(p.y*.69)-.5);
      return paint*(.66+.34*smoothstep(.01,.022+fwidth(p.y),stripe));
    }
    vec4 skid = texture2D(detail,p.xz*vec2(.19,.008));
    float wear = 1.-smoothstep(.11,1.82,abs(abs(p.x)-1.9));
    paint *= 1.-wear*smoothstep(.25,.78,skid.r+.27*(skid.a-.4))*.63;
    float joint = abs(fract((p.x+1.6)/3.2)-.5)*3.2;
    paint *= .67+.33*smoothstep(.012,.012+fwidth(p.x),joint);
    float tie = length(mod(p.xz+1.22,2.44)-1.22);
    return paint*(1.-.77*(1.-smoothstep(.058,.077+fwidth(p.x)*.45,tie))*(1.-smoothstep(.08,.29,fwidth(p.z))));
  }

  vec3 shade(vec3 p) {
    if (kind == PLAIN) return tint;
    if (kind == WATER) return river(p);
    if (kind == STRUCTURE) return structure(p,normalize(cross(dFdx(p),dFdy(p))));
    return valley(p,max(0.,gl_FrontFacing ? sunlight : -sunlight));
  }
`

const forest = `
  vec3 shade(vec3 p) {
    if (kind == TRUNK) {
      vec4 grain = texture2D(detail,vec2(p.x+p.z*.6,p.y*2.3+p.z*.4)*.16);
      return tint*(.40+grain.a+.29*grain.b);
    }
    vec4 branch = texture2D(detail,vec2(.12*p.x+.08*p.z,.46*p.y+.1*p.x));
    float shade = smoothstep(.19,.63,fract(tip*4.3+branch.a*1.25));
    return tint*(.20+.31*shade+1.22*branch.r+.29*tip)
           + vec3(.087,.085,.042)*max(0.,branch.a-.41)*tip;
  }
`

const peaks = `
  vec3 shade(vec3 p) {
    float light = max(0.,gl_FrontFacing ? sunlight : -sunlight);
    vec2 q = vec2(p.x*.76+p.z*.43,p.y*.72-p.z*.38);
    vec4 ridge = texture2D(detail,q*.0031);
    vec4 stone = texture2D(detail,q*vec2(.013,.006)+ridge.b*.054);
    float ice = smoothstep(.33,.64,(p.y-140.)*.0028 + up*.51 + .43*(ridge.r-.47) + .71*(stone.g-.53));
    vec3 bed = mix(vec3(.076,.077,.094),vec3(.201,.19,.18),ridge.a);
    vec3 snow = mix(vec3(.37,.49,.65),vec3(1.1,1.065,.98),light);
    vec3 alpine = mix(bed*(.39+light)*(.31+ridge.r*.72+stone.g*.65),snow*(.74+.36*ridge.g+.16*stone.a),ice);
    float fade = mix(kind == DISTANT ? .52 : .26,.86,1.-smoothstep(40.,310.,p.y));
    return mix(mix(alpine, haze, fade),tint,.08);
  }
`

// Keep the forest and horizon programs small. They already have separate
// meshes for culling, and only the horizon moves with the camera.
export function surfaceMaterial(world, layer) {
  const {
    colors,
    config: { terrain },
  } = world
  const inputs = `
    varying vec3 place;
    varying float tip;
    flat varying vec3 tint;
    flat varying int kind;
    flat varying float up, sunlight;
  `
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    fog: layer !== 'peaks',
    defines: surface,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      detail: { value: detailTexture() },
      rockLine: { value: terrain.rockLine },
      snowLine: { value: terrain.snowLine },
      haze: { value: new THREE.Color(colors.haze) },
    },
    vertexShader: `
      ${inputs}
      attribute vec4 coating;
      #include <fog_pars_vertex>
      void main(){
        place = position;
        tint = coating.rgb;
        int code = int(coating.a);
        kind = code & 15;
        up = float((code >> 4) & 1023) / 1023.;
        sunlight = float((code >> 14) - 511) / 511.;
        // Both the near pine tiers and distant cards put their tip last.
        tip = gl_VertexID % 3 == 2 ? 1. : 0.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        #ifdef USE_FOG
          // The streamed terrain has a horizontal radius. Leave the ground
          // beneath the aircraft visible through gaps in the cloud layer.
          vec3 offset = position - cameraPosition;
          offset.y *= mix(1., .32, smoothstep(340., 1200., cameraPosition.y));
          vFogDepth = length(offset);
        #endif
      }`,
    fragmentShader: `
      ${inputs}
      uniform sampler2D detail;
      uniform vec3 haze;
      uniform float rockLine, snowLine;
      #include <fog_pars_fragment>
      ${{ ground, forest, peaks }[layer]}
      void main(){
        gl_FragColor = vec4(max(vec3(0.),shade(place)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(1040.,1280.,vFogDepth));
        #endif
      }`,
  })
}
