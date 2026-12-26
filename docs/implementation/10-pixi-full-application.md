# Deferred plan: full-Pixi game application

Status: **deferred** — recorded by maintainer decision; not started in this revision.

## Goal

Render the complete game experience in PixiJS instead of composing screens from HTML/DOM controls. Campaign map, level HUD, boosters, confirmation prompts, transitions and result overlays should live in one persistent Pixi scene hierarchy so transitions into, out of and between levels can be animated with complete freedom.

## Motivation

- HTML/CSS screens limit cross-screen choreography: route swaps unmount and remount DOM trees, so board, HUD and campaign transitions compete with browser layout rather than a single scene graph.
- A persistent Pixi application can keep board, HUD, campaign nodes, overlays and transitions in one authored coordinate system with shared timing, easing, particles and audio cues.
- It avoids accidental "web page" behavior (document scrolling, DOM reflow, native control styling) and makes viewport-fit and game-like responsive scaling deterministic.

## Scope when started

- One Pixi `Application` and stage for campaign map, level play, result overlays and confirmation dialogs; no HTML-rendered game controls.
- Pixi-native text, bitmap/SDF fonts, sprites/atlases, hit areas, focus/keyboard navigation, screen-reader/accessibility bridge and responsive scaling for the active resolution tier.
- Scene/state router driven by authoritative React/XState/domain state without moving game rules into Pixi callbacks.
- Animated scene transitions between campaign, level, restart, next-level, victory and defeat; shared audio/transition choreography.
- Reuse existing original artwork and resolution tiers; no proprietary King assets.
- Keep the evidence workbench and level editor available until/unless separately migrated; preserve existing domain, progress, attempt persistence and seeded determinism contracts.

## Guardrails

- Authoritative game outcomes must remain in the domain engine; Pixi animations and input layers may only request commands and consume presentation events.
- Confirmations remain hard-coded for state-affecting actions; they must be keyboard accessible and expose equivalent accessible semantics.
- Do not regress reduced-motion behavior, bounded resolution, asset preload gating, offline/PWA behavior or viewport containment.
- Prefer a staged migration: extract current HUD/Overworld/overlay visual state into a Pixi scene layer behind a flag, verify input/accessibility/performance, then remove the HTML presentation path rather than maintaining two long-term UIs.

## Entry criteria

- Current HTML presentation has settled interaction/persistence behavior and tests/checks are green.
- A Pixi UI prototype demonstrates text rendering, touch/mouse/keyboard input, accessible labels, resolution scaling and one full level-to-campaign transition without regressing board input or presentation ordering.
- Performance and bundle-size impact are measured on mobile-sized viewports.

## Current state

The game currently renders the board in PixiJS (`src/PixiBoard.tsx`) while campaign, HUD, buttons, dialogs and result overlays are React/DOM with CSS. This deferred task covers replacing that HTML shell with a Pixi-rendered application; it is intentionally not part of the current presentation-polish revision.
