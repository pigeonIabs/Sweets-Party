#version 300 es
precision highp float;
uniform mat4 projection;
uniform float clock;
out vec2 uv;
flat out float strength;

void main(){
  vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2)-1.;
  // Each grille starts a note every half second. Overlapping lifetimes
  // leave a short, fading trail of alternating beamed pairs and eighths.
  float id=float(gl_InstanceID/2);
  float side=id-1.;
  float t=clock+.347*id+.5*float(gl_InstanceID%2);
  float age=fract(t);
  float beat=floor(t)*2.+float(gl_InstanceID%2)+7.*id;
  float b=beat*2.39996;
  float drift=sin(b)*(.35+.65*age);
  vec3 local=vec3(side*514.+drift*68.,-58.-age*151.,
                  mix(64.,144.,abs(side))+cos(b*2.)*23.+age*(42.+61.*sin(b*1.4)));
  vec3 world=DECK_ORIGIN+DECK_UNIT*vec3(local.x*DECK_RIGHT+local.y*vec2(-DECK_RIGHT.y,DECK_RIGHT.x),local.z);
  vec4 center=projection*vec4(world,1.);
  mat4 axes=transpose(projection);
  vec2 scale=vec2(length(cross(axes[0].xyz,axes[3].xyz)),length(cross(axes[1].xyz,axes[3].xyz)));
  float size=(26.+34.*age)*(1.+.51*smoothstep(6.,9.,center.w));
  float pair=step(.36,sin(b*1.87));
  uv=vec2(.25+.5*pair,.75)+corner*vec2(.249,-.249);
  strength=smoothstep(0.,.071,age)*(1.-smoothstep(.456,.806,age));
  float tilt=.126*sin(b+age*3.12);
  corner=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*corner;
  gl_Position=center+vec4(scale*corner*size*DECK_UNIT,0.,0.);
}
