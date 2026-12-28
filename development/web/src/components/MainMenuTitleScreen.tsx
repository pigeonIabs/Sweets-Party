import { Pin } from "../campaign/Prizes"
import { characterTokenArt } from "../game/assets"
import { Charm } from "../cottage/Cottage"
import "./MainMenuTitleScreen.css"

export function TableMenu(props: {
  busy: boolean
  onCampaign: () => void
  onMultiplayer: () => void
  onStartFreePlay: () => void
}) {
  return <main className="table-menu">
    <nav aria-label="Choose how to play">
      <button className="room-ticket" onClick={props.onCampaign}>
        <Pin id="comet" />Café Campaign
      </button>
      <button className="room-ticket berry-ticket" disabled={props.busy} onClick={props.onStartFreePlay}>
        <img alt="" src={characterTokenArt("kirby")} />Free Play<Charm name="play" />
      </button>
      <button className="room-ticket" onClick={props.onMultiplayer}>
        <span aria-hidden="true"><img alt="" src={characterTokenArt("bandana")} /><img alt="" src={characterTokenArt("meta")} /></span>
        Multiplayer
      </button>
    </nav>
  </main>
}
