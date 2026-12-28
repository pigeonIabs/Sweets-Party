// Native coordinates shared by the scenery generator and the moving parts.
export const outfalls = [[241,80,24],[484,67,19],[621,169,37],[102,195,32]] as const;
export const lamps = [[141,56],[548,52],[651,37],[305,151],[430,159]] as const;
export const waterline = 268;
export const millHill = (x:number) => 333 + 15*Math.cos(x*.011-1.7) + 5*Math.sin(x*.024) + 19*Math.exp(-((x-515)**2)/33000);
export const millHub = {x:500,y:Math.round(millHill(500))-23};
export const nearBank = (x:number) => 354 + 5*Math.sin(x*.016) + 3*Math.sin(x*.038+1);
