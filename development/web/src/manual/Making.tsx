import { Break, Copy, Figure, Heading, Nameplate, Ref } from "./print";

export function Making() {
  return (
    <>
      <Copy x={59} y={46} section="use" role="h3" size={18} kind="subhead">
        <span className="reading-only">2. </span>Use Your Ingredients
      </Copy>
      <Copy x={36} y={79} width={478}>There are 3 ways to use the ingredients you took.</Copy>

      <Copy x={36} y={118} role="h4" size={17.5}>1. Work on your own sweet.</Copy>
      <Copy x={52} y={146} width={470} size={16.4}>
        Place each chip just above its picture on your Sweet Card.
      </Copy>
      <Figure box={[526, 73, 172, 131]} alt="A Whispy Herb chip sits in the circle just above the herb on the Star Drops card." scale={1.4} />

      <Copy x={36} y={186} role="h4" section="share" size={17.5}>2. Help another player.</Copy>
      <Copy x={52} y={213} width={665} size={16.8}>
        <em>Share an ingredient to help a friend finish a sweet!</em><Break />
        Place it above the matching picture on their card. <em>You score <b>2 points</b> for each one.</em><Break />
        A red circle marks an ingredient that’s extra important to that sweet.<Break />
        Give a friend one of those, and <em>you score <b>3 points</b> instead!</em><Break />
        Move your score marker ahead by the number of points you earned.
      </Copy>
      <Figure box={[724, 130, 190, 191]} alt="On the Twinkle Peach Cookie card, giving the red-circled fruit earns 3 points. Giving the butter earns 2." scale={1.5}>
        <Copy x={768.5} y={148} center size={16} kind="blue-ink strong">3 points</Copy>
        <Copy x={871.25} y={148} center size={16} kind="blue-ink strong">2 points</Copy>
      </Figure>
      <Copy x={729} y={330} size={13.1} gap={20} width={221} kind="blue-ink">
        Share an ingredient for 2 points.<Break />Is it circled in red? Score 3!
      </Copy>

      <Copy x={36} y={362} role="h4" section="table" size={17.5}>3. Save it on your Table.</Copy>
      <Copy x={52} y={388} width={652} size={16.8}>
        Have extras or want to keep some ingredients for yourself? Save them on your Table.
      </Copy>
      <Copy x={52} y={415} width={553} size={16.6}>
        You can use them with the ingredients you take on your next turn.<Break />
        On your turn, you can also <em>put 3 ingredients from your Table back<Break />
        in the pouch</em> and take 1 Universal Drop from the supply.<Break />
        You can use it right away <em>in place of any ingredient!</em>
      </Copy>
      <Figure box={[609, 423, 335, 219]} alt="The three Table spaces, with a trade arrow pointing to a Universal Drop." scale={1.35}>
        <Copy x={881} y={624} center size={12.8} width={116} kind="blue-ink">Universal Drop</Copy>
      </Figure>
      <Copy x={616} y={417} width={330} size={12.7} kind="blue-ink">
        The 3 circles along the bottom make up your Table.
      </Copy>
      <Copy x={36} y={550} width={787}>
        Did someone just finish a sweet?<Break />
        See <em><Ref to="finish">How to Play 2 • Finishing a Sweet</Ref></em> below before you go on.
      </Copy>

      <Copy x={59} y={618} section="refill" role="h3" size={18} kind="subhead">
        <span className="reading-only">3. </span>Refill the Main Board
      </Copy>
      <Copy x={37} y={651} width={887}>
        Draw chips from the pouch to fill the empty spaces. There should be 9 chips on the main board again.<Break />
        A helper might pop out! <em>Only 1 helper can be on the main board at a time.</em><Break />
        If there’s more than 1 helper, keep any 1, put the rest back in the pouch, and draw replacements.<Break />
        <em>Once the main board is full, put the helper you used this turn back in the pouch.</em>
      </Copy>
      <Copy x={62} y={785} section="pass" width={850}>
        <span className="reading-only strong">4. </span>Pass the pouch to the player on your left. It’s their turn!
      </Copy>

      <Heading x={51} y={850} section="finish">How to Play 2 • Finishing a Sweet</Heading>
      <Copy x={27} y={894} width={895}>
        As soon as your Sweet Card has all the ingredients it needs, call out <em>“All done!”</em>
      </Copy>
      <Copy x={47} y={947} width={734} number={1}>
        If it’s your turn, <em>pause for a moment</em> when anyone calls out “All done!”<Break />
        The card’s owner moves their score marker ahead by the number of points on the card.<Break />
        <span className="aside-ink">You can finish a sweet even on someone else’s turn!</span>
      </Copy>
      <Copy x={47} y={1054} width={646} number={2} size={16.8}>
        <em>Put the ingredients from the finished sweet back in the pouch.</em><Break />
        <em>Keep Universal Drops out of the pouch.</em> Return them to the supply.<Break />
        Lay the finished Sweet Card faceup in front of your Cooking Board.
      </Copy>
      <Copy x={47} y={1161} width={717} number={3}>
        <em>Draw 1 new Sweet Card</em> and put it in the empty spot on your Cooking Board.<Break />
        If the deck is empty, leave that spot open and keep playing.
      </Copy>
      <Figure box={[774, 944, 158, 239]} alt="A finished Marshmallow Hot Chocolate, worth 5 points. Two Meteor Chocolate chips and one Waddle Dee Farm Milk chip sit above the card." scale={1.35}>
        <Nameplate x={852.5} y={1167.1} id={14} size={6.6} width={108} />
      </Figure>
      <Copy x={737} y={1043} center size={13.2} gap={17} kind="print-only" width={77}>
        A finished<Break />sweet
      </Copy>

      <Heading x={51} y={1242} section="end">How to Play 3 • When Sweets Making Ends</Heading>
      <Copy x={27} y={1287} width={911} size={16.7}>
        Once the deck is empty, <b className="making">Sweets Making</b> ends <em>as soon as one player finishes every sweet on their Cooking Board.</em><Break />
        But the game’s still on! The <Ref to="party"><b className="party">Sweets Party</b></Ref> is your chance to pull ahead!<Break />
        Line up your finished Sweet Cards in a single row. Put the following items away.
      </Copy>
      <Copy x={35} y={1377} width={849} size={15.6} kind="strong cleanup">
        <span>• Cooking Boards</span>　 <span>• Unfinished Sweet Cards</span>　 <span>• Ingredients (back in the pouch)</span>　 <span>• Pouch</span>　 <span>• Universal Drops</span>
      </Copy>
    </>
  );
}
