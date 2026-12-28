import { Break, Copy, Figure, Heading, Nameplate, Ref } from "./print";

const totals = [
  ["Blue", 913, 2, 0], ["Yellow", 940, 2, 1], ["Brown", 967, 2, 1],
  ["Yellow", 1022, 1, 1], ["Brown", 1049, 1, 1],
] as const;

const reminders = [
  <>You usually don’t score points for placing ingredients on your own Sweet Cards.</>,
  <>Your <Ref to="table">Table</Ref> holds up to 3 ingredients. Put any extras you can’t use or save back in the pouch.</>,
  <>On your next turn, you can use saved ingredients just like the ones you take from the main board.</>,
  <>When you trade for a Universal Drop, you can use it right away or save it on your Table.</>,
  <><Ref to="helpers">Meta Knight</Ref> raises your score for helping from 2 points to 3. Red-circled ingredients still earn just 3 points.</>,
  <>Put your helper back in the pouch only <Ref to="refill">after you’ve refilled the main board</Ref>.</>,
];

export function Party() {
  return (
    <>
      <Heading x={76} y={52} section="party" color="lilac">How to Play 4 • The Sweets Party (End of the Game)</Heading>
      <Copy x={29} y={96} width={900}>
        It’s time for the <b className="party">Sweets Party</b>! Get the Guest Cards ready and let’s send out some invitations!
      </Copy>
      <Copy x={49} y={149} width={720} number={1} size={16.5}>
        Shuffle the Guest Cards to make a deck. <em>Turn over the top 3 cards</em> and lay them in a row.
      </Copy>
      <Copy x={49} y={202} width={555} number={2} size={16.5}>
        <em>The last player to finish a sweet goes first.</em> Take turns clockwise,<Break />
        inviting <em>1 guest at a time</em> until <em>each player has invited 3 guests.</em><Break />
        Each guest you invite is worth the points on their card<Break />
        for every sweet you’ve finished in that guest’s color.
      </Copy>
      <Copy x={29} y={311} width={615} size={16.2} kind="aside-ink">
        Even if you didn’t finish a single sweet, be sure to invite your guests!
      </Copy>
      <Figure box={[607, 108, 344, 190]} alt="Magolor, Chip and Blade Knight are faceup beside the Guest Card deck." scale={1.3}>
        <Copy x={846} y={122} center size={13.1} width={217} kind="blue-ink">Turn over the top 3 cards.</Copy>
      </Figure>
      <Copy x={808} y={311} center size={13.1} width={268} kind="blue-ink">Always keep 3 Guest Cards faceup.</Copy>

      <Copy x={49} y={364} width={865} number={3}>
        There are 2 ways to invite a guest. Pick one on your turn.
      </Copy>
      <Copy x={44} y={391} width={885} kind="invitation-choices">
        <b className="choice">1</b> Choose 1 of the 3 faceup cards. Turn over the top card of the deck to fill the empty spot.<Break />
        <b className="choice">2</b> Take the top card of the deck without peeking. Who will it be?
      </Copy>
      <Copy x={49} y={470} width={888} section="friendship" number={4}>
        Now check the friendship icons on your finished Sweet Cards.<Break />
        Look where two cards meet in your row. If the characters match, they make a heart!<Break />
        <em>For each heart you make, you can invite 1 extra guest!</em>
      </Copy>
      <Figure box={[21, 539, 250, 105]} alt="The friendship icons are in the bottom corners of a Sweet Card.">
        <Copy x={146} y={629} center size={13.3} width={185} kind="blue-ink">Friendship icons</Copy>
        <Nameplate id={17} x={145} y={607.7} size={6.65} width={104} />
      </Figure>
      <Figure box={[277, 539, 593, 102]} alt="Two Bronto Burts make a heart. Waddle Dee and Cappy don’t match.">
        <Nameplate id={26} x={380.5} y={622.1} size={8.2} width={127} />
        <Nameplate id={1} x={573} y={622.1} size={7.9} width={126} />
        <Nameplate id={17} x={765} y={622.1} size={7.35} width={126} />
      </Figure>

      <Copy x={36} y={671} role="h3" size={18.2} kind="subhead lilac" section="scoring">Scoring at the Sweets Party</Copy>
      <Copy x={28} y={705} width={902} size={16.6}>
        Add up the points for each guest you invited. For every sweet you finished that matches the guest’s color,<Break />
        score the number of points on the Guest Card. Two special guests score a little differently!
      </Copy>
      <Copy x={28} y={774} width={716} size={16.5}>
        • <b>Lololo &amp; Lalala</b> give you <em>5 points for each pair of 1 pink sweet and 1 blue sweet.</em><Break />
        A sweet without a partner <em>earns no points from them.</em>
      </Copy>
      <Copy x={28} y={827} width={717} size={16.5}>
        • <b>Key Dee</b> gives you 1 point for each yellow sweet and 1 point for each brown sweet.
      </Copy>
      <Figure box={[749, 743, 195, 154]} alt="Lololo & Lalala have one two-color heart. Key Dee has two separate hearts." scale={1.45}>
        <Copy x={798.5} y={881} size={11.7} center width={95} kind="blue-ink">Lololo &amp; Lalala</Copy>
        <Copy x={895} y={881} size={12.8} center width={77} kind="blue-ink">Key Dee</Copy>
      </Figure>

      <Copy x={74} y={870} size={15.8} gap={19} center width={97} role="h4" section="example">Scoring<Break />Example</Copy>
      <Figure box={[69, 848, 455, 288]} alt="Magolor, Waddle Doo and Blade Knight, plus Key Dee. The sweets are pink, brown and yellow. Matching Bouncy icons make a heart.">
        <Nameplate id={1} x={151} y={1112.8} size={6.7} width={106} />
        <Nameplate id={36} x={295} y={1112.8} size={6.9} width={104} />
        <Nameplate id={14} x={441} y={1112.8} size={6.5} width={100} />
      </Figure>

      {totals.slice(0,3).map(([color, y, value, count]) =>
        <Score key={y} color={color} y={y} value={value} count={count} />)}
      <Copy x={535} y={995} size={15.8} width={405}>
        The matching icons make a heart. That’s 1 extra guest!
      </Copy>
      {totals.slice(3).map(([color, y, value, count]) =>
        <Score key={y} color={color} y={y} value={value} count={count} />)}
      <Copy x={535} y={1087} size={17.5} width={390}>That’s <b>6 points</b> in all from your guests!</Copy>
      <Copy x={26} y={1146} width={916} size={16}>
        Add your guest points and move your score marker. <em>The player with the most points is the best pastry chef in Dream Land!</em>
      </Copy>

      <Heading x={75} y={1197} section="reminders" color="pink">A Few Things to Remember</Heading>
      {reminders.map((children, i) => (
        <Copy x={27} y={1241+i*26.6} size={16.2} width={i === 5 ? 850 : 911} kind="reminder" key={i}>
          {children}
        </Copy>
      ))}
    </>
  );
}

function Score({ color, y, value, count }: { color: string; y: number; value: number; count: number }) {
  const total = value * count;
  return (
    <Copy x={535} y={y} size={16.3} width={385} kind="score">
      <span>{color}</span> {value} {value === 1 ? "point" : "points"} × {count} {count === 1 ? "sweet" : "sweets"}
      {" = "}{total} {total === 1 ? "point" : "points"}
    </Copy>
  );
}
