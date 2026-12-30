import { useLayoutEffect, useRef } from "react";
import { spellName, spellHint, type Spell, type SpellKind } from "../game/voidMagic";

const palettes = {
  thorns: ["#210d29","#701948","#cd285a","#ff7190","#fff4bc"],
  beam: ["#100a34","#3a2889","#107ad5","#5bf6ff","#efffff"],
  vortex: ["#140729","#501b82","#9841c9","#e19bff","#fff6ff"],
};

// Same native pixels on the warning and the chips. The marked silhouette
// stays distinctive without colour, and the lower-right counts remain clear.
const icons = {
  thorns: [
    "         k         ",
    "        kwk        ",
    "        kwk        ",
    "   k   khwhk   k   ",
    "  kwk  khwhk  kwk  ",
    "  khwk khwmk kwhk  ",
    "  khhk khhmk khhk  ",
    "k kmwhkkhhmkkwhmk k",
    "wkkmwhkhwhhmkhhmkkw",
    "khkkhhkhhhmmkhhkkhk",
    "khmkmmkhhhmmkmmkmhk",
    " kmhkmmhhwmmmmkhmk ",
    " kmmhmmhwkhmmhhmmk ",
    "  kdmhmhkwkmhmmdk  ",
    "  kddmmmhkhmmmddk  ",
    "   kddddhwhddddk   ",
    "   kmmmmmwmmmmmk   ",
    "    kdddddddddk    ",
    "     kkkkkkkkk     ",
  ],
  beam: [
    "         k         ",
    "        khk        ",
    "        khk        ",
    "       khwhk       ",
    "   k   kmwhk   k   ",
    "  khk khmwhhk khk  ",
    "   khkkhwwwhkkhk   ",
    "  kkkhmhwwwhmhkkk  ",
    "kkhhmhhwwwwwhhmhhkk",
    "khhwwwwwwwwwwwwwhhk",
    "kkhhmhhwwwwwhhmhhkk",
    "  kkkhmhwwwhmhkkk  ",
    "   khkkhwwwhkkhk   ",
    "  khk khhwmhk khk  ",
    "   k   khwmk   k   ",
    "       khwhk       ",
    "        khk        ",
    "        khk        ",
    "         k         ",
  ],
  vortex: [
    "       kkkkk       ",
    "    kkkhhhhhkk     ",
    "   khhwwwwhhmmkk   ",
    "  khwwhhhmmdddmhk  ",
    "  khhmmkkkddkkkmhk ",
    " khhmdkkkkkhhwkmhk ",
    " kmmdkkkhhwwhmkkmhk",
    "kmmkkkhwwhmmdkkkmmk",
    "kdmkkhwhkkkddkkkmmk",
    "kdmkkhhkkkkkkmhkkdk",
    "kmmkkkmmdkkkhwhkkdk",
    "kmmkkkddmmhwwhkkdmk",
    " kkmhkkhwwhhkkkdmmk",
    "  khhkkkmmkkkkdmhk ",
    "  khmkkkdddkkmmhhk ",
    "   khhmmddmmhhwhk  ",
    "    kkhhhhwwwwhk   ",
    "      kkmhhhhkk    ",
    "        kkkkk      ",
  ],
};

// A smaller cut of each emblem fits between neighbouring demand counters.
const chips = {
  thorns: [
    "      k      ",
    "     kwk     ",
    "  k  khk  k  ",
    " kwkkhwhkkwk ",
    " khmkhwhkmhk ",
    "kkhhkhmhkhhkk",
    "khmhmhmhmhmhk",
    "kmhmmmwmmmhmk",
    " kmhmhkhmhmk ",
    " kdmmmwmmmdk ",
    "  kdddddddk  ",
    "  kmmmhmmmk  ",
    "   kkkkkkk   ",
  ],
  beam: [
    "      k      ",
    "     khk     ",
    "  k  khk  k  ",
    " kkhkhwhkhkk ",
    "  kmhwwwhmk  ",
    "kkhmhwwwhmhkk",
    "khwwwwwwwwwhk",
    "kkhmhwwwhmhkk",
    "  kmhwwwhmk  ",
    " kkhkhwhkhkk ",
    "  k  khk  k  ",
    "     khk     ",
    "      k      ",
  ],
  vortex: [
    "    kkkkk    ",
    "  kkhhwwhkk  ",
    " khwhmmmmdhk ",
    " khmkkkkkmhk ",
    "khmkkhhhmkkhk",
    "kmkkhwkkhkkmk",
    "kmkhwkkkhkhmk",
    "kmkkhkkwhkkmk",
    "khkkmhhhkkmhk",
    " khmkkkkkmhk ",
    " khdmmmmhwhk ",
    "  kkhwwhhkk  ",
    "    kkkkk    ",
  ],
};

export function SpellIcon({ kind, target=false }: { kind: SpellKind; target?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = target ? 54 : 21;
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    const palette = palettes[kind];
    const ink = (x:number,y:number,w:number,h:number,tone:number) => {
      ctx.fillStyle = palette[tone];
      ctx.fillRect(x,y,w,h);
    };
    ctx.clearRect(0,0,size,size);
    if (target) {
      ctx.save();
      ctx.translate(27,27);
      for (const side of [-1,1]) {
        ctx.save();
        ctx.scale(side,1);
        if (kind === "thorns") {
          // A thorn breaks up through a black root beside the ingredient.
          for(let j=0;j<22;j++) {
            const x=16+Math.floor(j*.225);
            const r=Math.floor((22-j)/6);
            ink(x-r-1,8-j,2*r+3,1,0);
            ink(x-r,8-j,2*r+1,1,j>17 ? 4 : 2);
            if (j<17) ink(x-r,8-j,Math.max(1,r),1,j>8?4:3);
          }
          ink(14,8,7,2,1);
          ink(15,10,5,2,0);
          ink(20,-3,4,3,0);
          ink(22,-5,2,4,0);
          ink(21,-3,2,1,3);
        } else if (kind === "beam") {
          for(let i=-8;i<=8;i++) {
            const x=15+Math.round(Math.abs(i)*.63);
            ink(x-1,i,6,1,0);
            if (Math.abs(i)<8) {
              ink(x,i,4,1,2);
              ink(x,i,2,1,3);
              if (Math.abs(i)<5) ink(x,i,1,1,4);
            }
          }
          ink(18,-1,8,3,0); ink(18,0,7,1,3);
        } else {
          for(let j=0;j<36;j++) {
            const arc = j*.056-.88;
            const x=18*Math.cos(arc), y=18*Math.sin(arc);
            if (y>9&&side===1) continue;
            const wide = j<16?6:4;
            ink(Math.round(x)-2,Math.round(y),wide,3,0);
            ink(Math.round(x)+1,Math.round(y),1,2,j<18?3:2);
          }
        }
        ctx.restore();
      }
      ctx.restore();
    }
    const rows = target ? chips[kind] : icons[kind];
    rows.forEach((row,y) => [...row].forEach((v,x) => {
      const tone = "kdmhw".indexOf(v);
      if (tone>=0) ink(x+(target ? 16 : 1),y+(target ? 4 : 1),1,1,tone);
    }));
  }, [kind,size,target]);
  return <canvas ref={ref} width={size} height={size} className={target ? "void-mark" : "void-emblem"} aria-hidden="true" />;
}

export function SpellNotice({ spell, defending, bonus, party }: { party:boolean; spell?: Spell; defending: boolean; bonus:number }) {
  if (!defending || !spell) return <div className="void-warning" role="status">
    <div><strong>{party?"Magolor Soul":"Soul Melter EX"}</strong><span>{party
      ? bonus ? "Rift Beam earned a fourth pick" : "Magolor starts with 3 picks"
      : "Magolor starts each turn with 4 picks"}</span></div>
  </div>;
  return <div className="void-warning" role="status" aria-atomic="true"
    data-spell={spell.kind} data-outcome={spell.result} data-story={party}>
    <SpellIcon kind={spell.kind} />
    <div><strong>{spellName[spell.kind]}</strong>
      <span>{spellHint(spell)}</span>
    </div>
  </div>;
}
