# Handoff

Purpose: operator handoff | revision #13 | private

    Cap 100 cents | settled 42 | external loss 0 | held 0 | free 48
    Next step: Review the reported outcome and outstanding evidence. The task is closed.
    Scope is frozen. Anything outside explicit grants is excluded.

# Task brief

## Goal

    Prepare a short offline launch brief from a synthetic interview.

## Constraints

    - Use only supplied notes
    - Keep the draft local

## Policy

    Budget $1.00
    Task gates [Write]
    Always review Delete, Send, Spend, Publish and positive costs.
    draft [Write, Spend]
    notes [Read]

## Model routes

    triage -> economy-classifier
    coding -> strong-coder
    red_team -> independent-critic
    local -> local-instruct

## Skill briefing

    Turn interview notes into a short draft for human review.
    Inputs ["interview notes"]
    Outputs ["brief.md"]
    Tools ["notes", "draft"]
    Permissions [Read, Write, Spend]
    Estimate $0.00 per request

## Frozen pack versions

    briefing legacy
