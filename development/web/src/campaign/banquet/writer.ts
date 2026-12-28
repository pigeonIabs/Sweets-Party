import {type Ctx} from './stage'

// A three-quarter view toward the slate. The boots stay planted as he
// leans into the high strokes, then blinks to switch tools.
const ink:Record<string,string>={
  k:'#160c12',b:'#9c3110',r:'#d64a10',c:'#e76308',o:'#ff7b00',a:'#ff9c29',
  s:'#de7363',m:'#e79c73',p:'#f7ce84',h:'#f7e7bd',w:'#ffffff'
}
const head=[
  '........kkkkkkk........',
  '.....kkkoaaaaaokkk.....',
  '....kcoaaaaaaaaaock....',
  '...kompppmmoaaaaaock...',
  '...kmphhhppmaaaaaaok...',
  '..kmphhhhhhpsaaaaaock..',
  '..kmppphhpppmoaaaaaock.',
  '.ksmpppppppppoaaaaaock.',
  '.kpppppppppppsoaaaaaock',
  '.kmppppppppppmoaaaaaock',
  'kssmpppppmssppoaaaaaock',
  'kmppppppppmmppoaaaaaock',
  'kmpphhhhhhhhpmoaaaaaock',
  'kmmppphhhhppmsoaaaaocbk',
  '.ksmpppppppmscoooooccbk',
  '.kcmmmmmmmsccoooooccbk.',
  '..kbscssccccoooooccrbk.',
  '...kkbcccccccccccrbbk..',
  '.....kkbrrrrrrrbbbk....',
  '.......kkkkkkkkkk......'
]
const boots=[
  '...kkkkkk....kkkkkk....',
  '..ksmppmkk..ksmpppmk...',
  '..kmppppmk..kmphpppmk..',
  '..kmmppmsk..ksmppmmsk..',
  '...kssmsk....kssmskk...',
  '....kkkk......kkkk.....'
]
const paw=[
  '.oooc..',
  'oaaooc.',
  'oaaaook',
  'coooock',
  'bcccrbk',
  '.kbbbk.',
  '..kkk..'
]
const bodyArt=new Map<string,HTMLCanvasElement>()
export function writingPose(c:Ctx,x:number,y:number,reach:boolean,blink:boolean){
  const key=blink?'blink':reach?'reach':'watch'
  let img=bodyArt.get(key)
  if(!img){
    img=document.createElement('canvas')
    img.width=26;img.height=24
    const g=img.getContext('2d')!
    const put=(rows:string[],u:number,v:number)=>rows.forEach((row,j)=>{
      for(let i=0;i<row.length;i++)if(row[i]!=='.'){
        g.fillStyle=ink[row[i]];g.fillRect(u+i,v+j,1,1)
      }
    })
    put(boots,1,18)
    const left=reach?0:1,top=reach?1:2
    put(head,left,top)
    for(const i of [4,9]){
      if(blink)put(['kkk','.mm'],left+i-1,top+9)
      else put(['cs','wk','kk','kb','ks','bm'],left+i,top+(reach?5:6))
    }
    put(paw,left+15,top+11)
    bodyArt.set(key,img)
  }
  c.imageSmoothingEnabled=false
  c.drawImage(img,x-12,y-24)
}
