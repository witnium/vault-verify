# Witnium Vault Evidence Pack, format 3

A Witnium Vault Evidence Pack proves what Witnium Vault owns about one stored
version: the file's bytes and the version's manifest. Everything about the chain
(the witness, its signer, its Besu block and its Ethereum anchor) is proved by the
Witnium Chain verification pack it embeds, checked by `@witnium/chain-verify`. This
verifier checks its own layer, hands the Chain pack to `@witnium/chain-verify`, and then
binds the two, so a genuine Chain pack for some other witness never passes beside a
self-consistent file.

## 1. The pack

A JSON object with exactly these members:

| Member | Type | Meaning |
|---|---|---|
| `format` | string | `"witnium-vault-pack/3"` |
| `manifest` | string | The version's manifest: its exact bytes as UTF-8 text. Its SHA-256 is the witness's metadata commitment. |
| `chainPack` | string | The Witnium Chain verification pack: its exact bytes as UTF-8 text, unchanged from what Chain issued. |

The pack's text is exactly what `JSON.stringify` (ECMAScript) writes for an
object with these three members in this order: no whitespace, no other member
order, no duplicate or extra members. Both strings are well-formed Unicode (no
lone surrogates), so each has exactly one UTF-8 encoding, and a pack file is that
text encoded as UTF-8. A pack has one reading, and any other text is invalid.

Producers embed both documents exactly as issued: the manifest as Witnium Vault
stored it (its bytes are what the witness signs) and the Chain pack as Chain
issued it. The verifier can hold the manifest to that, through its hash; the Chain
pack's issuer signature covers a canonical form, so reformatting it would still
verify, and keeping its bytes is the producer's obligation. Neither embedded
document may repeat a member in any of its objects: JSON readers disagree on which
occurrence counts.

The file itself travels beside the pack, never inside it. Everything Witnium Vault
states about the version is in the manifest, which the witness signs; nothing
outside it is trusted. The two embedded documents are strings so that their bytes
survive any JSON re-serialization of the outer object.

## 2. The manifest

A JSON object written by Witnium Vault when the version was stored. Schema
`witnium-vault/version/2`; a `witnium-vault/version/1` manifest (written before the
version chain existed) has no `previous` member. The verifier reads:

| Member | Meaning |
|---|---|
| `schema` | `witnium-vault/version/1` or `witnium-vault/version/2` |
| `organizationId`, `vaultId`, `fileId`, `versionId` | Which version this is |
| `sha256` | SHA-256 of the file's bytes, 64 lowercase hex |
| `size` | The file's length in bytes |
| `previous` | `/2` only: `{ versionId, manifestSha256 }` of the version before it, or `null` for a file's first version. A `/1` manifest does not say. |
| `createdAt`, `createdBy` | When and by which person Witnium Vault stored it, as Witnium Vault states it |

`size` must be written as a plain integer (digits only, no fraction or exponent),
so the number read is the number written. Other members are not interpreted; the
manifest itself is in the pack.

## 3. Trust pins

The verifier's user supplies, from a source other than the pack:

- `organizationId`: the organization the evidence must belong to;
- `registry`: that organization's Witnium Vault registry contract on Witnium Chain;
- the `@witnium/chain-verify` trust file and an Ethereum RPC endpoint per anchor chain.
  For Chain packs 2.3 the endpoint must answer `eth_getLogs` over 10,000-block
  ranges, which `@witnium/chain-verify` uses to read the anchor contracts' events.

## 4. Verification

In order; the first failure decides the verdict.

1. The pack is in the form of §1, `format` is `witnium-vault-pack/3`, and both embedded documents are JSON with no repeated member. Otherwise **invalid**.
2. `chainPack` parses as JSON, and `@witnium/chain-verify` verifies it with the pinned trust file. A verdict other than `verified` is this pack's verdict, with the Chain reason.
3. The witness is on registry version 5 with full capability, and its signatures cover the data ID and the metadata commitment. Older registries do not sign the metadata commitment, so they cannot bind a manifest; their versions keep their `witnium-vault-proof/2` evidence. Otherwise **invalid**.
4. The witness's registry is the pinned `registry`. Otherwise **invalid**.
5. SHA-256 of the exact `manifest` bytes equals the witness's metadata commitment. Otherwise **invalid**.
6. The manifest parses, has a schema of §2, names the pinned `organizationId`, and its `sha256` equals the witness's data ID. Otherwise **invalid**.
7. When the Chain pack carries signer identities, every attested signer names the pinned organization. Otherwise **invalid**.
8. The file's SHA-256 equals the witness's data ID, and its length equals the manifest's `size`. Otherwise **invalid**. The file is read only here, after every other check, and may be streamed.

Then the verdict is **verified**.

## 5. What a verified pack proves, and what it does not

It proves that this file and this manifest were signed, as data ID and metadata
commitment, by a key authorized on the pinned registry, with everything
`@witnium/chain-verify` reports about that witness: the signing key, the Besu block, and
how the witness is dated through its Ethereum anchors. Read those dates as the Chain
verifier states them, including each anchor's validator-set status and what the
anchor commits to. An anchor that commits only the witness ID dates the witness ID;
a v5 witness ID does not include the metadata commitment, so the manifest is tied to
that date through the Besu evidence the Chain verifier checks (block, transaction
and committed seals), not by Ethereum alone.

The pins establish the registry and the organization the manifest names, not which
application wrote the manifest: an organization's Witnium Vault registry can also be
its Chain registry, so another signer authorized there could have signed a manifest
of the same shape. The manifest's statements (vault, file, version, predecessor, who
stored it, when) are what was committed, and they are as good as the authority of
the key that signed them. Who held that key is shown only when the Chain pack
carries signer identities, and then as Witnium's attestation: for a key Witnium
Vault used on a person's behalf, it names the person it acted for, never a signature
by that person. If the same commitments were witnessed more than once, the pack
identifies one of those witnesses, not a particular act of storing.

It does not show that the predecessor named in the manifest exists or is genuine:
that takes the predecessor's own pack, whose manifest SHA-256 must equal
`previous.manifestSha256`. It says nothing about versions that were never stored.
