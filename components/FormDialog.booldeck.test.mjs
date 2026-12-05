import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { act, createElement } = await jiti.import("react");
const { createRoot } = await jiti.import("react-dom/client");
const { FormDialog } = await jiti.import("./FormDialog.tsx");
const { I18nProvider } = await jiti.import("../hooks/useI18n.tsx");
const { prepareFormDialog } = await jiti.import("../lib/form-dialog.ts");

const DECK = `<form><p>Pick tickets</p><booldeck yes="Take it" no="Skip">
  <card name="a"><p>First?</p></card>
  <card name="b"><p>Second?</p></card>
</booldeck></form>`;

/** Mounts the ask form for `DECK` and hands `run` the DOM, the answers sent so far and a click helper. */
async function withDeck(run) {
  const window = new Window({ url: "http://localhost" });
  const previous = ["window", "document", "navigator", "localStorage", "IS_REACT_ACT_ENVIRONMENT"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, value] of [["window", window], ["document", window.document], ["navigator", window.navigator], ["localStorage", window.localStorage], ["IS_REACT_ACT_ENVIRONMENT", true]]) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const host = window.document.createElement("div");
  window.document.body.append(host);
  const root = createRoot(host);
  const responses = [];
  try {
    const request = { id: "ask-1", form: prepareFormDialog(DECK).client };
    act(() => root.render(createElement(I18nProvider, null, createElement(FormDialog, { request, onRespond: (response) => responses.push(response) }))));
    const button = (label) => [...host.querySelectorAll("button")].find((element) => element.textContent === label);
    /** Clicks an answer button and waits out the card's leave animation. */
    const answer = async (label) => {
      await act(async () => {
        button(label).click();
        await new Promise((resolve) => setTimeout(resolve, 250));
      });
    };
    await run({ host, button, answer, responses });
  } finally {
    act(() => root.unmount());
    window.happyDOM.abort();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test("a deck's answer buttons look alike until one is chosen, and skip says it sends no answer", async () => {
  await withDeck(async ({ host, button, answer }) => {
    const answers = () => [...host.querySelectorAll("button.booldeck-answer")];
    assert.deepEqual(answers().map((element) => element.textContent), ["Skip", "Skip (no answer)", "Take it"]);
    assert.equal(host.querySelector(".booldeck-answer.is-chosen"), null);
    await answer("Take it");
    act(() => button("Back").click());
    assert.equal(host.querySelector(".booldeck-answer.is-chosen")?.textContent, "Take it");
  });
});

test("Submit stays disabled and sends nothing until every card is answered or skipped", async () => {
  await withDeck(async ({ host, button, answer, responses }) => {
    const form = host.querySelector("form");
    assert.equal(button("Submit").disabled, true);
    act(() => form.requestSubmit());
    assert.deepEqual(responses, []);

    await answer("Take it");
    assert.equal(button("Submit").disabled, true);
    await answer("Skip (no answer)");
    assert.equal(button("Submit").disabled, false);

    act(() => button("Submit").click());
    assert.deepEqual(JSON.parse(responses[0].value).cards, { a: true });
  });
});
