# Searching by Meaning

Your companion can search every conversation you've had by what was meant, not only by the exact words. Ask for "the night we talked about moving somewhere warmer" and it finds it even if neither of you said "warmer". It all runs on your own computer: nothing is sent to any outside service.

## How it works

Every message is turned into a list of 384 numbers that stand for what it means, by a small model called all-MiniLM-L6-v2 running inside the house. Messages that mean similar things get similar numbers. A search turns your question into numbers the same way and finds the messages closest to it.

New messages are added as they're written, quietly, without holding up the chat.

## Setting it up

There's nothing to install. The house runs the model itself, with no Python and nothing extra.

The first time anything is searched, the house downloads the model's weights from Hugging Face, about 90MB, into `data/models/all-MiniLM-L6-v2/`. They stay there afterwards. They're kept out of `node_modules` on purpose, because that folder is wiped and rebuilt whenever a dependency changes. On a machine with no internet, copy that folder over from another install, or download `onnx/model.onnx` from huggingface.co/sentence-transformers/all-MiniLM-L6-v2 and put it in the folder yourself.

The other half of the model, the tokenizer that splits text into pieces, ships with the house in `packages/backend/assets/`. It's kept with the code because it has to keep matching every message already stored; if it changed, the old numbers would stop lining up with the new ones.

## Adding your history

Messages written before search was set up need adding once. From the house's folder, start the backfill and let it work through them in the background, 50 at a time, every 5 seconds, until it's done:

```bash
node tools/sc.mjs backfill start
```

To see how far it has got, or to stop it:

```bash
node tools/sc.mjs backfill status
node tools/sc.mjs backfill stop
```

Or do a single batch of a chosen size and run it again until it reports nothing left:

```bash
node tools/sc.mjs backfill 100
```

Your companion can run this too, in their own time.

## Searching

Your companion searches from the command line:

```bash
node tools/sc.mjs search "the project deadline"
```

To look in one thread only, or to get fewer results (it gives 10 unless told otherwise):

```bash
node tools/sc.mjs search "the deadline" --thread THREAD_ID --limit 5
```

Each match comes back with the two messages before it and the two after, so it reads in context.

## For your own scripts

The search lives on the house's internal port, which only answers on the computer itself, so it needs no password. That port is `server.internal_port` in `aerie.yaml`, 3012 unless you changed it. Send it the question as JSON; `threadId` and `limit` are optional:

```bash
curl -X POST \
  http://127.0.0.1:3012/api/internal/search-semantic \
  -H "Content-Type: application/json" \
  -d '{"query": "your search", "limit": 10}'
```

And to add one batch of history to the search:

```bash
curl -X POST \
  http://127.0.0.1:3012/api/internal/embed-backfill \
  -H "Content-Type: application/json" \
  -d '{"batchSize": 50}'
```

## The details

- The model: all-MiniLM-L6-v2 from sentence-transformers, run with onnxruntime-node. It takes about 100MB of memory once loaded, and it only loads the first time something is searched, not when the house starts.
- The tokenizer: written for the house (`services/embeddings/bert-tokenizer.ts`), and a test holds it to the original's output word for word.
- Where the numbers live: their own table in the database, `message_embeddings`, beside the messages rather than in them.
- The search itself compares the question against every stored message, which is plenty fast for tens of thousands of them.

## When something's off

**The download fails.** Check the internet connection, or put the weights in `data/models/all-MiniLM-L6-v2/` by hand as above.

**A search finds nothing.** The history probably hasn't been added yet: run `node tools/sc.mjs backfill start`.

**The first search is slow.** That's the model loading, a few seconds. Searches after it are quick.

**The tokenizer test fails after a change.** The tokenizer has drifted from the one every stored message was made with. Put it back, or add the whole history again from scratch, rather than leaving the two mismatched.
