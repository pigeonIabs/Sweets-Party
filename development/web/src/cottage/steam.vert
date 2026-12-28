#version 300 es
precision highp float;
uniform mat4 projection;
out vec3 ray,offset;
flat out vec2 depthCurve;
flat out float strength;

void main(){
  // Trace through a volume above the liquid. Its centre plane is perpendicular
  // to the viewing direction, including during the move toward the table.
  mat4 axes=transpose(projection);
  vec3 forward=axes[3].xyz;
  vec3 right=normalize(axes[0].xyz);
  vec3 up=cross(right,forward);
  vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2)-1.;
  vec3 across=.24*corner.x*right+.32*corner.y*up;
  offset=vec3(0.,.073,.21)+across;
  vec3 surface=vec3(TABLE_X,TABLE_Y,TABLE_Z)+vec3(COCOA_CENTER,.172);
  vec4 clip=projection*vec4(surface+offset,1.);
  // Depth is A + B / distance. Use the camera's current clipping planes.
  float slope=dot(axes[2].xyz,forward);
  depthCurve=.5*vec2(1.+slope,clip.z-slope*clip.w);
  vec2 screen=clip.xy/clip.w;
  ray=forward+right*screen.x/length(axes[0].xyz)
      +up*(screen.y-dot(axes[1].xyz,forward))/dot(axes[1].xyz,up);
  strength=1.-smoothstep(.90,.982,abs(forward.z));
  gl_Position=clip;
}
