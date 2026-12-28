#version 300 es
precision highp float;
layout(location=0) in vec4 bulb;
layout(location=1) in vec4 colourPhase;
uniform mat4 projection;
uniform bool bulbs;
out vec2 delta;
flat out vec4 lamp;
flat out vec4 source;

void main(){
  vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  if(!bulbs){
    gl_Position=vec4(corner*2.-1.,0.,1.);
    return;
  }
  delta=corner-1.;
  lamp=colourPhase;
  vec4 centre=projection*vec4(bulb.xyz,1.);
  // Remove any lens shift before projecting a circular volume of light.
  mat4 axes=transpose(projection);
  vec2 size=vec2(length(cross(axes[0].xyz,axes[3].xyz)),
                 length(cross(axes[1].xyz,axes[3].xyz)));
  gl_Position=centre+vec4(size*bulb.w*delta,0.,0.);
  float d=max(centre.w,.08);
  source=vec4(.5+.5*centre.xy/d,d,bulb.w);
}
