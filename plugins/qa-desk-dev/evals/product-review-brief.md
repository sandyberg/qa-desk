# Product brief: QA Desk

Read by the `product-review` skill (plugins/qa-desk-dev). Keep it short: who uses the product, the job each came to do, and the
words they use.

## What it is

A testing desk on top of Jira. It lists the tickets waiting for QA, checks whether the code that was built matches the
ticket, gives each ticket test cases that a tester or Claude can run, and updates Jira when testing is done.

## Who uses it, and the job they came to do

| Person | How often | The job | They give it |
|---|---|---|---|
| QA tester | Daily | "What should I test next, how, and how do I record the result?" | All day, but hates hunting |
| QA lead | Daily | "Where is every ticket in testing, who has it, what's blocked, what's ready to ship?" | A few minutes |
| Developer or PM | When sent a link | "What did QA find on my ticket, and what do I need to do?" | One minute |
| Hiring manager | Once | "What is this, and is it any good?" | About 30 seconds |

Teams have several testers working the same queue at once.

## Their words

Ticket, acceptance criteria, In QA, Dev / UAT / Prod, test case, steps, pass / fail, blocked, sent back, feature flag,
release. Not: connector, MCP, helper, snapshot, artifact, TC, AC.

## Where the work happens

Jira (tickets, statuses, comments), GitHub (code, deploys), the app under test in Chrome. Every time a person has to
leave QA Desk to finish a job is a cost.
