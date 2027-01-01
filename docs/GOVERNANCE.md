# Governance

Kinquiria is the project of one maintainer, Eduardo Firvida ([@efirvida](https://github.com/efirvida)).
There is no committee, foundation or company behind it, and no other body decides anything.

## Who decides

The maintainer decides what is merged, what is released and what the project will do. Every pull request is
reviewed by the maintainer ([CODEOWNERS](../.github/CODEOWNERS)).

## How a design decision is made

A decision that others will have to live with is written as a decision record (ADR) in
[`decisions/`](decisions/README.md): the context, every option considered with the reason it was rejected,
and the consequences. The records are public, and so is their history. A record is not rewritten: a later
one supersedes or amends it.

## Proposing a decision

Anyone can propose one:

1. Open an issue with the form "Architecture decision", or write the record from the
   [template](decisions/0000-template.md) and open a pull request
   ([how](decisions/README.md#adding-a-record)).
2. It is discussed in public, in the issue or the pull request.
3. It becomes `Accepted` when the maintainer agrees. A proposal that is not accepted keeps its discussion.

To challenge a decision already made, use the form "Falsation gate": say which claim is wrong and what
observation would prove it.

## Conduct and security

The [code of conduct](../CODE_OF_CONDUCT.md) is enforced by the maintainer.
Security problems are reported privately ([SECURITY.md](../SECURITY.md)).

## If this changes

If more people come to maintain the project, this page is changed by a pull request before anything else is.
