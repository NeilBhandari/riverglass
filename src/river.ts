import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'

// Reuse the reflection while the skyline is still. The ripples continue in the surface shader.
export function riverReflection(geometry: T.BufferGeometry, clock: { value: number }) {
  const plane = geometry
    .clone()
    .translate(0, -0.38, 0)
    .rotateX(Math.PI / 2)
  const mobile = window.innerWidth <= 900 || matchMedia('(pointer: coarse)').matches
  const mirror = new Reflector(plane, {
    textureWidth: mobile ? 512 : 768,
    textureHeight: mobile ? 384 : 512,
    multisample: 0,
    shader: {
      name: 'ChicagoRiver',
      uniforms: {
        color: { value: new T.Color() },
        tDiffuse: { value: null },
        textureMatrix: { value: new T.Matrix4() },
        time: { value: 0 },
        night: { value: 0 },
        gold: { value: 0 },
      },
      vertexShader: `
      uniform mat4 textureMatrix;
      varying vec4 reflected;
      varying vec2 p;
      void main() {
        p=position.xy;
        reflected=textureMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float time,night,gold;
      varying vec4 reflected;
      varying vec2 p;
      void main(){
        vec2 uv=reflected.xy/reflected.w;
        float a=sin(p.x*1.95+sin(p.y*.82+time)+time*1.05+1.2*sin(p.x*.41+p.y*.37));
        float b=sin(p.y*1.07+p.x*2.6+2.2*sin(p.y*.55-p.x*.78-time*.5));
        float c=sin(p.x*.76+p.y*.37+time+.83*sin(p.x*2.13+p.y*.11));
        float swell=sin(p.x*.124+time*.67+sin(p.y*.42));
        vec2 drift=vec2(.0018*(b+c)+.0007*swell,.0038*(a+1.1*b+c)+.003*swell);
        vec3 glint=texture2D(tDiffuse,uv+drift).rgb;
        glint+=texture2D(tDiffuse,uv+drift*1.6).rgb;
        glint+=texture2D(tDiffuse,uv-drift*.59).rgb;
        glint/=3.;
        vec3 base=mix(vec3(.012,.236,.264),vec3(.078,.122,.187),gold);
        base=mix(base,vec3(.002,.015,.046),night);
        float fresnel=smoothstep(120.,660.,abs(reflected.w));
        vec3 water=base*(.71+.075*(a+b)+.04*c)+glint*mix(.47+.16*fresnel,.96,night);
        vec3 sunPath=mix(vec3(.29,.36,.42),vec3(.85,.42,.128),gold);
        water+=smoothstep(2.31,2.96,a+b+c)*mix(sunPath,vec3(.034,.065,.10),night);
        gl_FragColor=vec4(water,1.);
        #include <colorspace_fragment>
      }`,
    },
  })
  mirror.rotation.x = -Math.PI / 2
  mirror.position.y = 0.38
  const material = mirror.material as T.ShaderMaterial
  material.side = T.DoubleSide
  material.uniforms.time = clock
  const previous = new T.Matrix4()
  const projection = new T.Matrix4()
  let dirty = true
  const update = mirror.onBeforeRender
  mirror.onBeforeRender = function (...args) {
    const camera = args[2]
    if (!dirty && previous.equals(camera.matrixWorld) && projection.equals(camera.projectionMatrix))
      return
    previous.copy(camera.matrixWorld)
    projection.copy(camera.projectionMatrix)
    update.apply(this, args)
    dirty = false
  }
  return {
    mirror,
    change(night: number, gold: number) {
      material.uniforms.night.value = night
      material.uniforms.gold.value = gold
      dirty = true
    },
  }
}
