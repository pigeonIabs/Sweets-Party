#version 300 es
precision highp float;
uniform highp sampler2D depth;
uniform sampler2D songSheet;
in vec2 uv;
flat in float strength;
out vec4 result;
void main(){
  if(gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
  vec4 note=texture(songSheet,uv);
  result=vec4(note.rgb,note.a*strength);
}
