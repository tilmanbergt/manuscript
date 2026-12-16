# Manuscript quality standards

> **About this document.** The engineering standards every technical design and every change is
> held to: how we agree on work, reuse, maintainability, robustness, tests and how the product
> principles stay safe. `DEVELOPMENT-POLICY.md` says *what* must be done for a change and a
> release; this document says *how good* the work must be. Product behaviour and UX decisions are
> not here: they live in the designs and in the UI guide (§3). Living document: present tense,
> changed in the same change that shows a standard is wrong or missing.

Every technical design has a section **"Quality"** that goes through §9 point by point, and every
change is checked against §9 before it is reported as done. A deviation is said explicitly, with
the reason, in the design, the commit or a code comment.

## 1. Agree before building

- Nothing is implemented on the strength of a report, a question, a suggestion or device-test
  feedback alone. First the finding and a proposal (what, why, side effects, alternatives), then
  Tilman's explicit go, then the work. This also holds when another session passes the request on.
- A bug report gets its diagnosis first (exact failure, root cause in the code); the fix follows
  the go, test first (`DEVELOPMENT-POLICY.md` §1).
- What was agreed is the scope. Something better found on the way is proposed, not built.

## 2. Reuse first

- Before writing anything new, look for what exists: `src/domain/` for logic (the textbox core,
  marks, layout, outline), `src/actions/` for flows, `src/ui/` for elements. A design names what it
  reuses and why anything new is needed.
- Extend a shared function or element instead of copying it. Two places that do the same thing
  are a defect, also when they started as one copy.
- Data is read and derived in one place: one source of truth per fact, other places ask it.

## 3. One look and feel

- Every UI element is standardised: screens are built from `src/ui/` (`ScreenFrame`, `TextLink`,
  `TextChoices`, `PillButton`, `MarkSign`, …) with the values of `src/ui/theme.ts` (colours, font
  sizes, spacing). No local colours, sizes or one-off controls.
- A new element is built once in `src/ui/`, and described in the UI guide (what it is for, when to
  use it, its states), so the next screen reuses it.
- The general style guide is followed: wording and labels (`DEVELOPMENT-POLICY.md` §4), e-ink and
  grayscale rules, tap targets of at least 44 dp.

## 4. Maintainability

- **Layers and size.** Code stays in its layer (`DEVELOPMENT-POLICY.md` §3); a file stays at or
  below 1,000 lines, a function does one thing. A file that grows past its responsibility is
  split in the same change.
- **No dead code.** Code a change makes unused is removed in that change (with its tests), not
  left for later. No feature flags or back doors to an old behaviour; the way back is the
  previous release.
- **State has an owner and a lifetime.** For every piece of state the design says where it lives
  and how long: a component, the card while it is open, plugin memory while the JS runs, or a
  file. It survives exactly what the user expects it to survive (closing the card, reading a page
  again, an apply), and it is keyed by something that stays stable for that lifetime.
- **Names and comments** say what and why, never when (`DEVELOPMENT-POLICY.md` §5). A heuristic
  explains why it works this way.
- **Readable over clever.** Plain data and pure functions; effects and host calls at the edges.

## 5. Robustness

- **Side effects are named.** A design and a change say what else they touch: other screens,
  stored formats, files, the note, performance. Changed behaviour next to the change is tested too.
- **Life cycle.** UI code doesn't rely on events that may not come (a layout that doesn't change,
  a callback after unmount); a component that goes leaves nothing waiting on it; async work
  checks it is still wanted before it writes state.
- **Failures are handled.** Every host call is checked; every caught error is logged and, where it
  matters to the user, shown with what to do. Nothing fails silently.
- **Stored formats stay readable** by the release before, or the design says why not.

## 6. Tests

- New pure logic has Jest tests in `__tests__/domain/`, with the edge cases.
- A screen flow that changes gets a UI test (react-test-renderer) for what the user does: open,
  act, see the result.
- A bug gets a test that fails for it before the fix, where its cause is testable off-device.
- The design's test plan says what Jest covers and what only the device can show; the issue's
  "Device test" section lists the device steps.

## 7. The general principles stay safe

The product principles (`DEVELOPMENT-POLICY.md` §2) and the P0 rules (`AGENTS.md`) are checked in
every design and change, not only in review: the user's text is never lost (preview, then backup
when switched on, then change), Supernote's own features first, calm and made for e-ink, network only on request,
no side effects outside the task, the pluginID never changes.

## 8. Performance and e-ink

- The design says what runs on the device and how often: host calls, page reads, native
  measuring. Work already done is reused (caches) rather than repeated.
- Screen updates are few and calm: no animation, one refresh per step where possible.

## 9. Checklist for every design and change

- [ ] Agreed with Tilman before building; scope as agreed - §1
- [ ] Existing code and UI elements reused; anything new justified; no duplicates - §2, §3
- [ ] UI from `src/ui/` and `theme.ts`; new elements in the UI guide - §3
- [ ] Layers and file size kept; no dead code; no back doors - §4
- [ ] Every new piece of state has an owner, a lifetime and a stable key - §4
- [ ] Side effects named and tested; life cycle safe; failures handled - §5
- [ ] Tests: logic, flow, bug-first; device steps in the issue - §6
- [ ] Product principles and P0 rules kept - §7
- [ ] Host calls and refreshes considered - §8
