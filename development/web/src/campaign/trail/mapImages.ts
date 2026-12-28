// The map unmounts during a match. Keep its images and any pending loads
// across visits, letting the browser decode each layer when it is drawn.
export function mapImageLoader<Key extends string>(urls:Record<Key,string>){
  const cache=new Map<Key,Promise<HTMLImageElement>>();

  function request(id:Key){
    return new Promise<HTMLImageElement>((resolve,reject)=>{
      const img=new Image();
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error(`Could not load map image "${id}"`));
      img.src=urls[id];
    });
  }

  function load(id:Key){
    const existing=cache.get(id);
    if(existing)return existing;
    const pending=request(id).catch(async ()=>{
      await new Promise(resolve=>setTimeout(resolve,350));
      return request(id);
    }).catch(error=>{
      cache.delete(id);
      throw error;
    });
    cache.set(id,pending);
    return pending;
  }

  return async <K extends Key = Key>(keys:readonly K[]=Object.keys(urls) as K[])=>{
    const entries=await Promise.all(keys.map(async id=>[id,await load(id)] as const));
    return Object.fromEntries(entries) as Record<K,HTMLImageElement>;
  };
}
