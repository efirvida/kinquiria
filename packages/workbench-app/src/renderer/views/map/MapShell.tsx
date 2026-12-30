import { Trans, useLingui } from "@lingui/react/macro";
import { ReactFlowProvider } from "@xyflow/react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import {
  goClaim,
  goFile,
  goReference,
  HREF,
  mapHref,
  noteHref,
  useAddressValue,
} from "../../route";
import { useLooking, useLookingIn } from "../../shell/looking";
import { AskDialog, NameDialog } from "../../ui/AskDialog";
import { ChangedOutside, NotSaved } from "../../ui/ChangedOutside";
import {
  type Card,
  firstWords,
  freePlace,
  linksOfCard,
  mapInWords,
  type NewCard,
} from "../../ui/canvas";
import { Empty } from "../../ui/Empty";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { type MenuAction, MenuButton, type MenuRow } from "../../ui/Menu";
import { runThere } from "../../ui/menu-commands";
import { useDockDefault } from "../../ui/panels";
import { useTrash } from "../../ui/useTrash";
import { ClaimDetails } from "../notes/ClaimDetails";
import { NoteDetails } from "../notes/NoteDetails";
import { NotesDock } from "../notes/NotesDock";
import { NotesSide } from "../notes/NotesSide";
import { placeHref } from "../notes/note-kind";
import type { NoteEntry } from "../notes/note-list";
import { mapName, wordsOf } from "../notes/note-text";
import type { NoteSession } from "../notes/useNotes";
import { useFollow, useNotesDesk } from "../notes/useNotesDesk";
import { CardDetails, LineDetails, SuggestedDetails } from "./CardDetails";
import { MapCanvas, type Point, type Tool } from "./MapCanvas";
import { MapActionsContext } from "./nodes";
import { PickDialog, type PickKind } from "./PickDialog";
import { useCards } from "./useCards";
import { useMap } from "./useMap";
import type { MapSession } from "./useMapSession";
import { type SuggestedCard, useSuggested } from "./useSuggested";

type Asked =
  | { readonly kind: "rename" }
  | { readonly kind: "delete" }
  | { readonly kind: PickKind; readonly at?: Point; readonly inPlaceOf?: string };

const cardOfNote = ({ path, title, text }: NoteEntry): NewCard => ({
  file: path,
  embed: { kind: "note", title, excerpt: wordsOf(text) },
});

/** A map (docs/design/mockups/map.html): the canvas between the side panel of Notes and the dock with the selected card or line. */
export function MapShell(props: {
  /** The open map, kept above this view (`useMapSession`): leaving the view does not drop it. */
  session: MapSession;
  /** The notes and the open one, kept above this view for the same reason (`useNotes`). */
  notes: NoteSession;
}) {
  return (
    <ReactFlowProvider>
      <Shell {...props} />
    </ReactFlowProvider>
  );
}

function Shell({ session, notes: noteSession }: { session: MapSession; notes: NoteSession }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const map = useMap(session);
  useLooking(map.path === undefined ? {} : { file: { path: map.path } });
  const desk = useNotesDesk({ session: noteSession, maps: session.maps });
  const { notes, claims, suggestions } = desk;
  const cards = useCards(map.nodes, notes, claims);
  const suggested = useSuggested(session);
  const wantedNote = useAddressValue("note");
  const leaving = useFollow({
    kind: "map",
    wanted: useAddressValue("path"),
    path: map.path,
    dirty: map.dirty,
    open: map.openMap,
    href: mapHref,
    asking: map.asking,
  });
  useDockDefault(380);
  const [tool, setTool] = useState<Tool>("select");
  const [from, setFrom] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [asked, setAsked] = useState<Asked>();
  const trash = useTrash();
  const [minimap, setMinimap] = useState(false);
  // A folded section stays as the person left it, whichever card is selected.
  const [linksOpen, setLinksOpen] = useState(false);
  const center = useRef<() => Point>(() => ({ x: 0, y: 0 }));
  const name = map.path === undefined ? "" : mapName(map.path);

  const { dirty, save, select, setText, setLabel, add, replace } = map;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      if (dirty) void save();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, save]);
  const pickTool = (next: Tool) => {
    setTool(next);
    setFrom(undefined);
  };

  /* ---------- What is selected ---------- */
  const chosen = map.nodes.filter(({ selected }) => selected);
  const lines = map.edges.filter(({ selected }) => selected);
  useLookingIn(map.path, chosen.length === 0 ? undefined : { cards: chosen.map(({ id }) => id) });
  const node = chosen.length === 1 && lines.length === 0 ? chosen[0] : undefined;
  const edge = lines.length === 1 && chosen.length === 0 ? lines[0] : undefined;
  const card = node === undefined ? undefined : cards.cards.get(node.id);
  const cardWith = (path: string) =>
    [...cards.cards].find(([, one]) => one.kind === "note" && one.path === path)?.[0];
  // The note the address names: its card is selected; without a card on this map, its details are shown with "Add to this map".
  const findCard = useRef(cardWith);
  findCard.current = cardWith;
  const { loaded } = map;
  useEffect(() => {
    if (loaded && wantedNote !== undefined) select(findCard.current(wantedNote));
  }, [loaded, wantedNote, select]);
  const outside =
    loaded &&
    wantedNote !== undefined &&
    chosen.length + lines.length === 0 &&
    cardWith(wantedNote) === undefined
      ? cards.notes.get(wantedNote)
      : undefined;
  const shownNote = card?.kind === "note" ? card.path : outside?.path;
  // Once something else is selected the address no longer names that note: choosing it again in the panel finds it again.
  const last = useRef<string>(undefined);
  const { path: mapPath } = map;
  useEffect(() => {
    const left = last.current === wantedNote && shownNote !== wantedNote;
    last.current = shownNote;
    if (left && wantedNote !== undefined && mapPath !== undefined)
      window.history.replaceState(null, "", mapHref(mapPath));
  }, [shownNote, wantedNote, mapPath]);

  /* ---------- What can be done ---------- */
  const write = (id: string) => window.setTimeout(() => setEditing(id), 0);
  /** Where a card goes that nobody gave a place: the middle of what is seen, or beside it when a card is there. */
  const free = () => freePlace(map.nodes, center.current());
  const newText = (at: Point) => write(add({ text: "" }, at));
  /** A note left on the map: one that is already there is shown, not put twice. */
  const dropNote = (path: string, at: Point) => {
    const dropped = cards.notes.get(path);
    if (dropped === undefined) return;
    if (cardWith(path) === undefined) add(cardOfNote(dropped), at);
    else if (map.path !== undefined) window.location.hash = mapHref(map.path, path);
  };
  const askAbout = (words: string): MenuRow => ({
    label: words,
    icon: "sparkle",
    agent: true,
    run: () => desk.askWith(words),
  });
  const openCard = (id: string) => openRow(id)?.run?.();
  const openRow = (id: string): MenuAction | undefined => {
    const one = cards.cards.get(id);
    const goTo = (href: string) => () => {
      window.location.hash = href;
    };
    switch (one?.kind) {
      case "reference":
        return {
          label: t`Open in Library`,
          icon: "external",
          run: () => goReference(one.ref),
        };
      case "claim":
        return { label: t`Open claim`, icon: "target", run: () => goClaim(one.id) };
      case "note": {
        const note = cards.notes.get(one.path);
        const href = note?.origin === "source" ? placeHref(note, embedQuote(id)) : undefined;
        return href !== undefined
          ? { label: t`Open in reader`, icon: "external", run: goTo(href) }
          : { label: t`Open note`, icon: "file-text", run: goTo(noteHref(one.path)) };
      }
      case "image":
        return { label: t`Open figure`, icon: "image", run: () => goFile(one.path) };
      case "file":
        return { label: t`Open file`, icon: "file", run: () => goFile(one.path) };
      case "link":
        return /^https?:\/\//i.test(one.url)
          ? {
              label: t`Open link`,
              icon: "external",
              run: () => window.open(one.url, "_blank", "noopener,noreferrer"),
            }
          : undefined;
      default:
        return undefined;
    }
  };
  const embedQuote = (id: string): string => {
    const embed = map.nodes.find((one) => one.id === id)?.data.embed;
    return embed?.kind === "note" ? (embed.quote ?? "") : "";
  };
  /** Makes a note of a text card, which then shows that note. */
  const makeNote = async (id: string, text: Extract<Card, { kind: "text" }>) => {
    const title = firstWords(text) || t`Empty card`;
    const body = text.title === undefined ? "" : text.body;
    try {
      const made = await bridge.request("notes.create", {
        title: title.replace(/…$/, ""),
        ...(body === "" && !text.body.includes("\n") ? {} : { text: body || text.body }),
      });
      replace(id, {
        file: made.path,
        embed: { kind: "note", title, excerpt: wordsOf(body || text.body) },
      });
    } catch (error) {
      noteSession.fail(error instanceof Error ? error.message : String(error));
    }
  };

  const cardRows = (id: string): readonly MenuRow[] => {
    const one = cards.cards.get(id);
    const flowNode = map.nodes.find((candidate) => candidate.id === id);
    if (one === undefined || flowNode === undefined) return [];
    const group = one.kind === "group";
    const opens = openRow(id);
    const written = one.kind === "text" || group;
    return [
      ...(opens === undefined ? [] : [{ ...opens, keys: "Enter" }]),
      ...(written
        ? [
            {
              label: group ? t`Rename` : t`Edit`,
              icon: "pencil" as const,
              keys: "F2",
              run: () => write(id),
            },
          ]
        : []),
      ...(opens !== undefined || written ? (["-"] as const) : []),
      ...(group
        ? []
        : [
            {
              label: t`Copy`,
              icon: "copy" as const,
              keys: "Ctrl+C",
              run: () => map.copy(flowNode),
            },
          ]),
      ...(one.kind === "text"
        ? [
            {
              label: t`Change kind`,
              icon: "layers" as const,
              sub: [
                {
                  label: t`Note`,
                  icon: "file-text" as const,
                  run: () => void makeNote(id, one),
                },
                {
                  label: t`Reference`,
                  icon: "library" as const,
                  run: () => setAsked({ kind: "reference", inPlaceOf: id }),
                },
                {
                  label: t`Claim`,
                  icon: "target" as const,
                  run: () => setAsked({ kind: "claim", inPlaceOf: id }),
                },
              ],
            },
          ]
        : []),
      ...(group
        ? []
        : ([
            { label: t`Group`, icon: "frame", keys: "Ctrl+G", run: () => map.group(flowNode) },
            {
              label: t`Bring forward`,
              icon: "arrow-up",
              keys: "]",
              run: () => map.bringForward(id),
            },
            "-",
            {
              label: t`Ask the agent`,
              icon: "sparkle",
              agent: true,
              sub: [askAbout(t`Suggest connections`), askAbout(t`Find related notes`)],
            },
            "-",
          ] satisfies readonly MenuRow[])),
      { label: t`Remove from map`, icon: "trash", keys: t`Del`, run: () => map.removeNode(id) },
    ];
  };
  const lineRows = (id: string): readonly MenuRow[] => [
    { label: t`Label…`, icon: "pencil", run: () => write(id) },
    { label: t`Reverse`, icon: "arrow-left-right", run: () => map.reverse(id) },
    "-",
    {
      label: t`Ask the agent`,
      icon: "sparkle",
      agent: true,
      sub: [askAbout(t`Explain this link`), askAbout(t`Suggest connections`)],
    },
    "-",
    { label: t`Delete link`, icon: "trash", keys: t`Del`, run: () => map.removeEdge(id) },
  ];
  const canvasRows = (at: Point): readonly MenuRow[] => [
    { label: t`Add text here`, icon: "type", keys: "N", run: () => newText(at) },
    {
      label: t`Add a reference…`,
      icon: "library",
      run: () => setAsked({ kind: "reference", at }),
    },
    { label: t`Add a claim…`, icon: "target", run: () => setAsked({ kind: "claim", at }) },
    "-",
    ...(map.copied === undefined
      ? []
      : [
          {
            label: t`Paste`,
            icon: "clipboard" as const,
            keys: "Ctrl+V",
            run: () => map.pasteCopied(at),
          },
        ]),
    { label: t`Fit view`, icon: "maximize", keys: "0" },
    "-",
    {
      label: t`Ask the agent`,
      icon: "sparkle",
      agent: true,
      sub: [askAbout(t`Suggest connections`), askAbout(t`Suggest a card from the library`)],
    },
  ];
  const adding = (): readonly MenuRow[] => [
    { label: t`Text`, icon: "type", keys: "N", run: () => newText(free()) },
    { label: t`Group`, icon: "frame", run: () => add("group", free()) },
    "-",
    { label: t`A note…`, icon: "file-text", run: () => setAsked({ kind: "note" }) },
    { label: t`A reference…`, icon: "library", run: () => setAsked({ kind: "reference" }) },
    { label: t`A claim…`, icon: "target", run: () => setAsked({ kind: "claim" }) },
    { label: t`An image or a file…`, icon: "image", run: () => setAsked({ kind: "file" }) },
  ];
  const more = (): readonly MenuRow[] => [
    askAbout(t`Suggest connections`),
    "-",
    { label: t`Rename map…`, icon: "pencil", run: () => setAsked({ kind: "rename" }) },
    { label: t`Delete map…`, icon: "trash", run: () => setAsked({ kind: "delete" }) },
  ];

  const actions = useMemo(
    () => ({
      cards,
      setText,
      setLabel,
      editing,
      edit: setEditing,
      from,
      suggested: { decide: suggested.decide, busy: suggested.busy },
    }),
    [cards, setText, setLabel, editing, from, suggested.decide, suggested.busy],
  );
  const makeFrom = useCallback((title: string) => desk.newNote(title), [desk.newNote]);

  /* ---------- Details ---------- */
  const offer = suggested.selected;
  const pickSuggested = (one: SuggestedCard) => {
    select(undefined);
    suggested.select(one.proposalId);
  };
  const ties: readonly {
    readonly key: string;
    readonly name: string;
    readonly label: string;
    readonly agent: boolean;
    go(): void;
  }[] =
    offer !== undefined
      ? offer.to === undefined || !cards.cards.has(offer.to)
        ? []
        : [
            {
              key: offer.to,
              name: cards.nameOf(offer.to),
              label: t`suggested`,
              agent: true,
              go: () => select(offer.to),
            },
          ]
      : node === undefined
        ? []
        : [
            ...linksOfCard(node.id, map.edges).map(({ id, label }, index) => ({
              key: `${id} ${index}`,
              name: cards.nameOf(id),
              label,
              agent: false,
              go: () => select(id),
            })),
            ...suggested.cards
              .filter(({ to }) => to === node.id)
              .map((one) => ({
                key: one.proposalId,
                name: one.title,
                label: t`suggested`,
                agent: true,
                go: () => pickSuggested(one),
              })),
          ];
  const connected: ReactNode = (node !== undefined || offer !== undefined) && (
    <Fold
      key={node?.id ?? offer?.proposalId}
      label={<Trans>Connected to</Trans>}
      opened={linksOpen}
      onToggle={setLinksOpen}
      end={<span className="meta">{ties.length === 0 ? t`nothing yet` : ties.length}</span>}
    >
      {ties.length > 0 && (
        <ul className="np-used np-links">
          {ties.map(({ key, name: called, label, agent, go }) => (
            <li key={key}>
              {agent ? <Icon name="sparkle" className="ico-agent" /> : <Icon name="link" />}
              <button className="trunc" type="button" onClick={go}>
                {called}
              </button>
              <span className="kind">{label}</span>
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
  const note = shownNote === undefined ? undefined : cards.notes.get(shownNote);
  let details: ReactNode;
  if (offer !== undefined)
    details = (
      <>
        <SuggestedDetails card={offer} failure={suggested.failure} />
        {connected}
      </>
    );
  else if (edge !== undefined)
    details = (
      <LineDetails
        edge={edge}
        cards={cards}
        onWords={() => write(edge.id)}
        onDelete={() => map.removeEdge(edge.id)}
      />
    );
  else if (note !== undefined)
    details = (
      <NoteDetails
        key={note.path}
        note={note}
        suggestions={suggestions}
        claims={claims}
        rows={desk.rows(note, { inMap: true })}
        withText
        foldUsed={false}
        first={
          outside === undefined
            ? undefined
            : {
                label: t`Add to this map`,
                run: () => add(cardOfNote(outside), free()),
              }
        }
        extra={connected}
        before={desk.before}
        onAsk={desk.askAgent}
        onMake={makeFrom}
        onClaim={goClaim}
      />
    );
  else if (card?.kind === "claim" && claims.has(card.id))
    details = (
      <>
        <ClaimDetails id={card.id} />
        {connected}
      </>
    );
  else if (node !== undefined && card !== undefined)
    details = (
      <>
        <CardDetails
          node={node}
          card={card}
          cards={cards}
          rows={() => cardRows(node.id)}
          onEdit={() => write(node.id)}
          onAsk={desk.askAgent}
        />
        {connected}
      </>
    );
  else
    details = (
      <p className="muted">
        <Trans>Select a card or a line to see what it is and what it is connected to.</Trans>
      </p>
    );

  const about = useMemo(
    () => [
      ...(map.path === undefined
        ? []
        : [
            {
              icon: "network" as const,
              shown: name,
              told: `The question is about the map "${name}" of this project (${map.path}).\n${mapInWords(map.nodes, map.edges, cards.nameOf)}`,
            },
          ]),
      ...(node === undefined || card === undefined
        ? []
        : [
            {
              icon: cards.kindOf(card).icon,
              shown: cards.nameOf(node.id),
              told: `The selected card is "${cards.nameOf(node.id)}".`,
            },
          ]),
    ],
    [map.path, map.nodes, map.edges, name, cards, node, card],
  );

  const none = map.path === undefined;
  return (
    <>
      <NotesSide
        notes={notes}
        maps={desk.maps}
        failure={desk.failure}
        page="map"
        map={map.path}
        note={shownNote}
        making={desk.making}
        rowsOf={(one) => desk.rows(one, { inMap: true })}
      />
      <main className="main" aria-label={t`Map`}>
        {none && !map.maps.loading && map.maps.data?.length === 0 && (
          <Empty
            title={t`Think on a canvas`}
            acts={
              <button className="btn" type="button" onClick={() => runThere("map", t`New map…`)}>
                {t`New map…`}
              </button>
            }
          >
            {t`A map has your notes, references and figures as cards, which you place and join as you see them.`}
          </Empty>
        )}
        {!none && (
          <>
            <div className="toolbar" role="toolbar" aria-label={t`Map`}>
              <h1 className="map-title trunc">{name}</h1>
              {map.dirty && <NotSaved />}
              <MenuButton
                commands={t`This map`}
                align="start"
                className="btn btn-sm"
                id="map-add"
                label={t`Add`}
                name={t`Add`}
                rows={adding}
              >
                <Icon name="plus" />
                <Trans>Add</Trans>
              </MenuButton>
              <span id="cv-tools">
                <button
                  className="btn btn-sm"
                  type="button"
                  aria-pressed={tool === "connect"}
                  title={t`Connect (C): click a card, then another`}
                  onClick={() => pickTool(tool === "connect" ? "select" : "connect")}
                >
                  <Icon name="link" />
                  <Trans>Connect</Trans>
                </button>
              </span>
              <MenuButton
                commands={t`This map`}
                align="start"
                className="btn btn-ghost btn-icon btn-sm"
                id="map-more"
                label={t`More`}
                name={t`More`}
                title={t`More`}
                rows={more}
              >
                <Icon name="more" />
              </MenuButton>
            </div>
            {map.failure !== undefined && <Failure>{map.failure}</Failure>}
            {noteSession.failure !== undefined && <Failure>{noteSession.failure}</Failure>}
            {map.conflict !== undefined && (
              <ChangedOutside
                title={
                  map.conflict.revision === "absent"
                    ? t`This map was deleted outside the app`
                    : t`This map changed outside the app`
                }
                body={t`Your changes are still here and are not saved.`}
                busy={map.saving}
                onMine={() => void map.save(map.conflict?.revision)}
                onOther={() => {
                  if (map.conflict?.revision !== "absent") return void map.reload();
                  map.close();
                  window.location.hash = HREF.notes;
                }}
              />
            )}
            {loaded && map.nodes.length === 0 && (
              <p className="map-hint">
                {t`Add a note, a reference, a claim or a figure with Add, and connect them as you see them.`}
              </p>
            )}
            {loaded && !suggested.waiting && (
              <MapActionsContext.Provider value={actions}>
                <MapCanvas
                  key={map.path}
                  name={name}
                  map={map}
                  tool={tool}
                  onTool={pickTool}
                  from={from}
                  onFrom={setFrom}
                  center={center}
                  cardRows={cardRows}
                  lineRows={lineRows}
                  canvasRows={canvasRows}
                  onOpen={openCard}
                  onNewText={newText}
                  onDropNote={dropNote}
                  minimap={minimap}
                  onMinimap={setMinimap}
                  suggested={suggested}
                />
              </MapActionsContext.Provider>
            )}
          </>
        )}
      </main>
      <NotesDock
        tab={desk.tab}
        onTab={desk.setTab}
        about={about}
        offers={[
          t`Suggest connections`,
          t`Suggest a card from the library`,
          t`What is missing in this map?`,
        ]}
        ask={desk.ask}
      >
        <MapActionsContext.Provider value={actions}>{details}</MapActionsContext.Provider>
      </NotesDock>
      {asked?.kind === "rename" ? (
        <NameDialog
          title={t`Rename map`}
          label={t`Name`}
          action={t`Rename`}
          initial={name}
          save={async (next) => {
            const path = await map.rename(next);
            if (path !== undefined) window.location.hash = mapHref(path);
          }}
          onClose={() => setAsked(undefined)}
        />
      ) : asked?.kind === "delete" ? (
        <AskDialog
          title={t`Delete this map?`}
          action={trash.action}
          danger
          act={async () => {
            await map.remove(trash.params).catch((failure: unknown) => {
              trash.failed(failure);
              throw failure;
            });
            window.location.hash = HREF.notes;
          }}
          onClose={() => setAsked(undefined)}
        >
          <p>
            {trash.toTrash && <Trans>It goes to the trash of this computer.</Trans>}{" "}
            <Trans>
              The cards that only hold text go with it. Your notes, references and claims stay.
            </Trans>
          </p>
        </AskDialog>
      ) : (
        asked !== undefined && (
          <PickDialog
            kind={asked.kind}
            notes={notes}
            claims={claims}
            onPick={(made) => {
              if (asked.inPlaceOf !== undefined) replace(asked.inPlaceOf, made);
              else add(made, asked.at ?? free());
            }}
            onClose={() => setAsked(undefined)}
          />
        )
      )}
      {desk.dialog}
      {leaving}
    </>
  );
}
