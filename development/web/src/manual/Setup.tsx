import { Break, Copy, Figure, Heading, Nameplate, Ref } from "./print";

export function Setup() {
  return (
    <>
      <Figure box={[9, 30, 329, 132]} alt="Kirby’s Sweets Party" />
      <Copy x={518} y={96} center role="h1" size={38} gap={46} width={270} kind="book-title">How to Play</Copy>
      <Copy x={518} y={144} center size={12.8} kind="copyright">©Nintendo / HAL Laboratory, Inc.</Copy>
      <Copy x={683} y={43} size={17.5} gap={26.5} kind="facts" width={253}>
        2–4 players<Break />20–40 minutes<Break />Ages 8 and up
      </Copy>
      <Copy x={683} y={124} size={15.5} gap={20} kind="credit" width={253}>
        Game design by Kenichiro Kita<Break />HAL Laboratory, Inc.
      </Copy>

      <Heading x={37} y={189} section="intro" color="pink">What’s Cooking?</Heading>
      <Figure box={[764, 215, 130, 168]} alt="Kirby in a chef’s hat, whisk at the ready." />
      <Copy x={14} y={234} width={744} size={18.1} kind="lede">
        Kirby’s friends are coming for a Sweets Party today, and there’s so much to do!<Break />
        Whip up as many treats as you can, and lend your friends a hand along the way!
      </Copy>
      <Copy x={14} y={287} width={742}>
        Score the most points to become the best pastry chef in Dream Land!<Break />
        First comes <Ref to="turn"><b className="making">Sweets Making</b></Ref>. Then it’s time for the <Ref to="party"><b className="party">Sweets Party</b></Ref>!
      </Copy>
      <Copy x={14} y={340} width={744}>
        In <b className="making">Sweets Making</b>, gather the ingredients on your Sweet Cards. Finish sweets to score points!<Break />
        You score for sharing ingredients, too. Will you lend a hand or keep that last egg for yourself?
      </Copy>
      <Copy x={14} y={394} width={913}>
        At the <b className="party">Sweets Party</b>, invite guests who love your sweets. The extra points could put you in the lead!
      </Copy>

      <Heading x={37} y={444.5} section="setup" color="pink">Getting Ready</Heading>
      <Copy x={14} y={490} width={913}>
        Set up the cards and boards as shown. <span className="aside-ink">The picture shows a game for 4 players.</span>
      </Copy>
      <SetupDiagram />

      <Copy x={35} y={542} width={298} number={1} size={16.6}>
        Punch out the round ingredient and<Break />
        helper chips. Put them in the pouch.<Break />
        <em>Keep the square Universal Drop chips<Break />
        out of the pouch.</em>
      </Copy>
      <Copy x={35} y={676} width={390} number={2}>
        Put the main board in the middle of the table.
      </Copy>
      <Copy x={35} y={729} width={368} number={3}>
        Choose a Cooking Board in your favorite color<Break />
        and place it in front of you.
      </Copy>
      <Copy x={35} y={809} width={369} number={4}>
        Place all the score markers on space <em>0</em> of the<Break />
        main board. Yours is the same color as your<Break />
        Cooking Board. Move your marker ahead<Break />
        whenever you score points.
      </Copy>
      <Copy x={35} y={943} width={383} number={5}>
        Put all the Universal Drops together in one spot.<Break />
        This is the <em>supply</em>.
      </Copy>
      <Copy x={35} y={1023} width={543} number={6}>
        Deal <em>3 Sweet Cards facedown</em> to each player.<Break />
        Put the undealt cards back in the box. You won’t need them.
      </Copy>
      <Copy x={35} y={1076} width={688}>
        Look at your 3 cards. <em>Choose 2 and place them faceup on your Cooking Board.</em><Break />
        Collect each player’s third card. Shuffle these cards to make a facedown deck.
      </Copy>
      <Copy x={35} y={1157} width={855} number={7}>
        Draw 9 chips from the pouch and fill the spaces in the middle of the main board.<Break />
        You might draw a helper! <em>Only 1 helper can be on the main board at a time.</em><Break />
        If you draw 2 or more, keep any 1, put the others back in the pouch, and draw replacements.
      </Copy>
      <Copy x={14} y={1264} width={686}>
        All set! Play rock-paper-scissors or choose another way to decide who goes first.<Break />
        Give that player the pouch and let <Ref to="turn"><b className="making">Sweets Making</b></Ref> begin!
      </Copy>
      <Copy x={14} y={1344} width={669} size={16.4} kind="aside-ink">
        You won’t need the Guest Cards until the end of the game.<Break />
        See <Ref to="party">How to Play 4 • The Sweets Party</Ref> on page 4.
      </Copy>
      <Copy x={741} y={1092} size={15.5} gap={27} width={201} kind="print-only">
        Guest Cards<Break />(for the end of the game)
      </Copy>
      <Figure box={[706, 1212, 148, 147]} alt="Kirby, King Dedede, Meta Knight and Bandana Waddle Dee." />
      <Copy x={780} y={1375} center size={16} kind="strong">Helpers (4 kinds)</Copy>
    </>
  );
}

function SetupDiagram() {
  return (
    <Figure box={[312, 508, 630, 538]} alt="Four Cooking Boards surround the main board. Each player has two faceup Sweet Cards. The supply, pouch and draw pile are within reach.">
      <Copy x={404} y={606} center>(1) Chips</Copy>
      <Copy x={667} y={839} center size={15.9} kind="halo" width={144}>(2) Main board</Copy>
      <Copy x={667} y={905} center size={15.7} kind="halo" width={153}>(3) Cooking Board</Copy>
      <Copy x={501} y={660} center size={16} width={158}>(4) Score markers</Copy>
      <Copy x={838} y={590} center size={16}>(5) Supply</Copy>
      <Copy x={493} y={901} center size={16} width={154}>(6) Sweet Cards</Copy>
      <Copy x={545} y={952} center size={16}>Deck</Copy>
      <Copy x={893} y={992} center size={16}>(7) Pouch</Copy>
      <Nameplate id={36} x={628} y={569.7} angle={180} size={3.9} width={57} />
      <Nameplate id={26} x={706.5} y={569.7} angle={180} size={4.2} width={57} />
      <Nameplate id={5} x={452.2} y={745} angle={90} size={3.75} width={57} />
      <Nameplate id={33} x={452.2} y={823.5} angle={90} size={3.65} width={57} />
      <Nameplate id={14} x={881.5} y={745} angle={-90} size={3.65} width={57} />
      <Nameplate id={17} x={881.5} y={823.5} angle={-90} size={3.55} width={57} />
      <Nameplate id={1} x={627.75} y={999.2} size={3.65} width={57} />
      <Nameplate id={24} x={706.5} y={999.2} size={4} width={57} />
    </Figure>
  );
}
