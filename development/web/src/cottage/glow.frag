#version 300 es
precision highp float;
uniform highp sampler2D depth;
uniform float clock,night;
in vec2 delta;
flat in vec4 lamp,source;
out vec4 result;

float visible(vec2 uv){
  // Invert the cottage camera's perspective depth. The glow can hug its
  // own glass, but stops at a closer object passing in front of the lamp.
  float d=.071/(1.0015-texture(depth,uv).r);
  return smoothstep(-.374,-.256,(d-source.z)/source.w);
}
void main(){
  float r2=dot(delta,delta);
  if(r2>1.) discard;
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(depth,0));
  float weight=visible(source.xy)*visible(uv);
  float t=clock*(1.43+.31*sin(lamp.w*2.))+lamp.w;
  float sparkle=pow(.5+.5*cos(1.66*t+lamp.w),12.);
  float glow=.78+.177*sin(t)+.138*sparkle;
  vec2 ray=abs(delta);
  float crosslight=exp(-57.*min(ray.x,ray.y)-4.9*length(ray));
  float soft=.513*exp(-6.9*r2)+.79*exp(-28.*r2);
  vec3 c=lamp.rgb*glow*soft*(.53+.54*night);
  c+=mix(lamp.rgb,vec3(1.),.79)*crosslight*(.28+1.41*sparkle);
  result=vec4(c*weight,0.);
}
