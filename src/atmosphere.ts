import * as T from 'three'

// Art-directed local time. These colours and angles are a visual preview, not a weather feed.
const frames = [
  // Hour, upper sky, middle sky, horizon, clouds, hemisphere, sunlight, ambient, key, window light
  [12, 0x0951a9, 0x62bbf2, 0xe0f0ff, 0xfffcf6, 0xeaf6ff, 0xffefcd, 1.52, 2.62, 0],
  [16, 0x245ead, 0x95c2ed, 0xffd8a0, 0xfff3df, 0xf0eafa, 0xffd093, 1.4, 2.44, 0],
  [17.3, 0x4263a0, 0xe5a7a2, 0xffbd70, 0xffdcc7, 0xe3d1f1, 0xffb564, 1.23, 2.18, 0.06],
  [18, 0x38427c, 0xef8882, 0xffb354, 0xffc7a6, 0xb8b6e8, 0xff9b48, 1.03, 1.88, 0.24],
  [18.9, 0x202d69, 0x86609a, 0xff926a, 0xf29996, 0x8f9fdd, 0xfb8692, 0.83, 1.02, 0.61],
  [20, 0x091944, 0x2b4c8c, 0xa985a0, 0x8578a8, 0x718ff2, 0x90afff, 0.69, 0.52, 0.88],
  [22, 0x020a21, 0x0c2350, 0x474974, 0x384b6d, 0x688bee, 0x8daaf7, 0.53, 0.35, 1],
]
const vertexShader = `
varying vec3 look;
varying vec3 screenRay;
void main(){
  look=position;
  vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0);
  screenRay=clip.xyw;
  gl_Position=clip.xyww;
}`
const fragmentShader = `
varying vec3 look;
varying vec3 screenRay;
uniform vec4 mapFrame;
uniform mat4 projectionMatrix;
uniform vec2 bearing;
uniform vec3 highSky, lowSky, horizon, vapor, sun, haze;
uniform float night, gold, aerial;
float hash(vec2 p){
  vec3 h=fract(vec3(p.xyx)*vec3(.1031,.11369,.13787));
  h+=dot(h,h.yzx+19.19);
  return fract((h.x+h.y)*h.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main(){
  vec3 d=normalize(look);
  // The steep aerial camera would point below the horizon. Give the sky its own
  // lens centred over the usable map area while retaining the orbit's azimuth.
  vec2 screen=screenRay.xy/screenRay.z;
  float opacity=1.;
  #ifdef AERIAL_HAZE
    // Soften the far edge of the finite district where it meets the sky.
    float band=(screen.y-mapFrame.y)/(1.-mapFrame.y);
    opacity=aerial*smoothstep(.27,.66,band);
    if(opacity<=.001)discard;
  #endif
  vec2 lens=(screen-mapFrame.xy)*vec2(projectionMatrix[1][1]/projectionMatrix[0][0],1.)*mapFrame.z;
  vec3 wide=vec3(-bearing.y + lens.x*bearing.x, lens.y, -bearing.x - lens.x*bearing.y);
  d=normalize(mix(d,normalize(wide),mapFrame.w));
  float a=max(0.,d.y);
  vec3 sky=mix(horizon,lowSky,1.-exp(-a*9.));
  sky=mix(sky,highSky,smoothstep(.02,.61,a));
  float narrow=smoothstep(.86,1.12,mapFrame.z);
  float s=distance(d,normalize(sun+vec3(0.,.135,.097-.25*narrow)*mapFrame.w*gold));
  vec3 shine=mix(vec3(1.,.98,.81),vec3(1.,.58,.24),gold);
  float halo=exp(-s*3.7)*.57+exp(-s*18.)*.55;
  sky+=shine*halo*(1.-night);
  if(a>.01){
    vec2 q=d.xz/(.1+a);
    q=vec2(q.x*2.7+q.y*.4,q.y*1.12);
    float w=noise(q)*.51+noise(q*2.4)*.27+noise(q*5.7)*.14+noise(q*13.)*.08;
    float cloud=smoothstep(.58,.855,w)*smoothstep(.025,.24,a);
    sky=mix(sky,vapor,cloud*(.55-.33*night));
    vec2 star=d.xz/(1.+a)*229.;
    vec2 p=floor(star);
    float l=hash(p);
    vec2 cell=fract(star)-.15-.7*vec2(hash(p+.333),hash(p+.555));
    float r=length(cell);
    sky+=smoothstep(.08,.38,a)*smoothstep(.73,1.,night)*step(.963,l)*(.26+.64*hash(p+3.))*exp(-r*r*105.);
    vec3 moon=normalize(vec3(-1.,.415-.04*mapFrame.w,-.254));
    float m=distance(d,moon);
    float moonlight=smoothstep(.67,.98,night);
    sky+=vec3(.72,.81,1.)*moonlight*(.21*exp(-m*11.)+.14*exp(-m*41.)+.88*(1.-smoothstep(.022,.024,m)));
    sky=mix(sky,vec3(1.,.99,.88),(1.-smoothstep(.024,.027,s))*(1.-night));
  }
  vec3 lowerSky=haze;
  if(mapFrame.w>0. && d.y<0.){
    float depth=smoothstep(.0,.76,-d.y);
    vec2 q=d.xz/(.15-d.y);
    float wisps=smoothstep(.43,.85,noise(q*3.2)*.67+noise(q*8.5)*.33);
    vec3 air=mix(haze,lowSky,.31*depth);
    air=mix(air,highSky,depth*(.12+.48*night));
    air=mix(air,vapor,wisps*depth*.28);
    lowerSky=mix(haze,air,mapFrame.w);
  }
  sky=mix(sky,lowerSky,smoothstep(0.,.18,-d.y));
  gl_FragColor=sRGBTransferEOTF(vec4(sky,opacity));
  #include <colorspace_fragment>
}`
export function createAtmosphere(
  scene: T.Scene,
  fog: T.Fog,
  sky: T.HemisphereLight,
  sun: T.DirectionalLight,
) {
  const uniforms = {
    mapFrame: { value: new T.Vector4(0, 0, 1, 0) },
    bearing: { value: new T.Vector2(1, 0) },
    highSky: { value: new T.Color() },
    lowSky: { value: new T.Color() },
    horizon: { value: new T.Color() },
    vapor: { value: new T.Color() },
    haze: { value: new T.Color() },
    sun: { value: new T.Vector3() },
    night: { value: 0 },
    gold: { value: 0 },
    aerial: { value: 0 },
  }
  const dome = new T.Mesh(
    new T.SphereGeometry(1, 32, 16),
    new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      side: T.BackSide,
      depthWrite: false,
    }),
  )
  dome.frustumCulled = false
  dome.renderOrder = 900
  scene.add(dome)
  // Shade only pixels occupied by distant map geometry in the upper band.
  // The dome already supplies the open sky. Skip the pass for close views.
  const veil = new T.Mesh(
    dome.geometry,
    new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      defines: { AERIAL_HAZE: 1 },
      transparent: true,
      side: T.BackSide,
      depthWrite: false,
      depthFunc: T.GreaterDepth,
    }),
  )
  veil.frustumCulled = false
  veil.renderOrder = 901
  scene.add(veil)
  function frame(camera: T.PerspectiveCamera, angle: number, horizon: number, wide: number) {
    uniforms.aerial.value = wide
    veil.visible = wide > 0
    const blend = 1 - T.MathUtils.smoothstep(camera.fov, 37, 57)
    const centerX = -camera.projectionMatrix.elements[8]
    uniforms.mapFrame.value.set(centerX, 1 - 2 * horizon, 0.316 / horizon, blend)
    uniforms.bearing.value.set(Math.cos(angle), Math.sin(angle))
  }
  function light(hour: number) {
    hour = T.MathUtils.clamp(hour, 12, 22)
    const idx = Math.max(
      1,
      frames.findIndex((f) => f[0] >= hour),
    )
    const lo = frames[idx - 1],
      hi = frames[idx]
    const t = (hour - lo[0]) / (hi[0] - lo[0])
    const color = (i: number) =>
      new T.Color(lo[i]).convertLinearToSRGB().lerp(new T.Color(hi[i]).convertLinearToSRGB(), t)
    const n = (i: number) => T.MathUtils.lerp(lo[i], hi[i], t)
    const gold = Math.max(0, 1 - Math.abs(18 - hour) / 2.7)
    const night = n(9)
    uniforms.highSky.value.copy(color(1))
    uniforms.lowSky.value.copy(color(2))
    uniforms.horizon.value.copy(color(3))
    uniforms.vapor.value.copy(color(4))
    uniforms.night.value = night
    uniforms.gold.value = gold
    uniforms.sun.value.set(-1, 0.19 + 0.12 * (18 - hour), 0.207 + 0.14 * (18 - hour)).normalize()
    uniforms.haze.value.copy(color(3)).lerp(color(2), 0.23)
    fog.color.copy(uniforms.haze.value).convertSRGBToLinear()
    sky.color.copy(color(5)).convertSRGBToLinear()
    sky.groundColor
      .set(0x9ebde4)
      .lerp(new T.Color(0xf38165), gold * 0.52)
      .lerp(new T.Color(0x202b56), night)
    sky.intensity = n(7)
    sun.color.copy(color(6)).convertSRGBToLinear()
    sun.intensity = n(8)
    const angle = ((hour - 12) * Math.PI) / 9
    sun.position.set(
      0.68 - 1.68 * Math.sin(angle * 0.8),
      Math.max(0.25, 1.2 - (hour - 12) * 0.15),
      0.68 + 0.27 * Math.sin(angle),
    )
    if (hour >= 19)
      sun.position.lerp(new T.Vector3(0.55, 0.84, -0.5), T.MathUtils.smoothstep(hour, 19, 21))
    sun.position.normalize().multiplyScalar(1060)
    return { night, gold, reflection: color(2).convertSRGBToLinear() }
  }
  return { light, frame }
}
