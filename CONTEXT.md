# Podstead publishing

Podstead keeps podcast work private until an authorized release publishes it. Agent tasks can open a focused view to help someone make a specific decision.

## Language

**Podcast**: A show and its episodes, identified by a stable feed address. “Show” refers to the podcast's shared metadata, such as its title, owner and artwork.

**Working revision**: A saved, private version of show or episode content. Saving it does not change what listeners receive.

**Release**: A proposed publication of exact saved revisions, or withdrawal of an episode. Preparing a release does not authorize publication.

**Accepted release**: A release whose publication or schedule has been authorized. Revoking the authorizing credential does not cancel it; cancellation is a separate action.

**Released manifest**: The exact show and episode revisions currently published, including each episode's original publication time.

**Upload attempt**: Transfer of one selected media file, with a stable recovery identity while it is unfinished. Editing podcast metadata does not start another attempt.

**Task view**: A focused continuation of an agent task, used to inspect or change one resource. It is not a permanent administration dashboard.

**Distribution progress**: Locally recorded setup or listing status for a podcast platform. Saving progress does not submit the feed to that platform.

**Upload operation**: One claimed part write, completion or abortion within an upload attempt. Its persisted identity prevents overlapping or late requests from changing newer transfer state. Completion becomes irreversible when sealing starts; an uncertain outcome is retried with the same attempt.
