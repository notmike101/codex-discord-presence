// SPDX-License-Identifier: GPL-3.0-only

/**
 * A session observation carrying only pseudonymous identity.
 *
 * @typedef {object} Observation
 * @property {string} id - Session digest.
 * @property {string} project - Group digest.
 * @property {number} time - Unix milliseconds.
 * @property {boolean} active - False supersedes older evidence.
 * @property {string} [repo] - Local origin fingerprint.
 * @property {"snapshot"} [source] - Monitor evidence uses the longer lifetime.
 * @property {string} [origin] - Producer digest.
 * @property {boolean} [privateOnly] - Restrict naming to trusted snapshot metadata.
 * @property {string|false} [git] - Fingerprint or false for an invalid origin.
 */

/**
 * Legacy anonymous aggregate from a separate host.
 *
 * @typedef {object} RemoteCounts
 * @property {number} sessions - Active turns.
 * @property {number} projects - Distinct groups.
 * @property {number} time - Snapshot Unix milliseconds.
 */

/**
 * Origin supplied by an authorized snapshot producer.
 *
 * @typedef {object} GitInfo
 * @property {string|null} [originUrl] - Clean HTTPS or SSH origin.
 * @property {string|null} [originFingerprint] - Alternative normalized repository digest.
 */

/**
 * One opaque session before hashing.
 *
 * @typedef {object} FeedSession
 * @property {string} id - Stable session identifier.
 * @property {string} [group] - Opaque project key.
 * @property {GitInfo} [gitInfo] - Optional repository evidence.
 */

/**
 * Complete replacement of one producer’s session list.
 *
 * @typedef {object} Snapshot
 * @property {string} source - Stable producer ID.
 * @property {FeedSession[]} sessions - Current sessions.
 * @property {number} time - Unix milliseconds.
 */

/**
 * Minimal subset of a Codex hook payload.
 *
 * @typedef {object} HookEvent
 * @property {string} session_id - Thread identifier.
 * @property {string} hook_event_name - Lifecycle event name.
 * @property {string} [cwd] - Working directory.
 * @property {string|null} [agent_id] - Child agent identifier.
 */

/**
 * Public references configured locally.
 *
 * @typedef {object} Artwork
 * @property {string} [working] - Default key or URL.
 * @property {string} [parallel] - Multi-session key or URL.
 * @property {string} [fallback] - Static application key.
 * @property {string} [parallelFallback] - Static multi-session key.
 * @property {boolean} [nullSignal] - Enable pose-specific tooltips.
 */

/**
 * One exact source/session/group binding.
 *
 * @typedef {object} RemoteMapping
 * @property {string} repository - GitHub owner and repository.
 * @property {string} label - Approved capitalization.
 */

/**
 * Options consumed by the worker. Missing options use private defaults.
 *
 * @typedef {object} Settings
 * @property {string} [applicationId] - Discord application snowflake.
 * @property {string} [githubOwner] - Owner for public catalogue queries.
 * @property {string} [gitSource] - Trusted monitor name.
 * @property {boolean} [remote] - Read legacy counts.
 * @property {boolean} [feeds] - Read producer snapshots.
 * @property {boolean} [observeServer] - Read loaded Codex threads.
 * @property {Record<string,string>} [publicProjects] - Retired path labels ignored for privacy.
 * @property {Artwork} [art] - Approved image choices.
 * @property {Record<string,RemoteMapping>} [verifiedRemote] - Bindings indexed by compound digest.
 */

/**
 * Only displayable public projects and a count of anonymous groups.
 *
 * @typedef {object} Projects
 * @property {Set<string>} names - Approved names.
 * @property {Map<string,string>} links - GitHub URLs indexed by name.
 * @property {number} privateCount - Anonymous group count.
 */

/**
 * In-memory state preserved across polls.
 *
 * @typedef {object} ViewState
 * @property {number} [last] - Last observation in milliseconds.
 * @property {number} [start] - Continuous activity start in seconds.
 * @property {string} [membership] - Serialized set of verified URLs.
 * @property {number} [pageStart] - Rotation epoch in milliseconds.
 */

/**
 * Public repository action.
 *
 * @typedef {object} Button
 * @property {string} label - Visible project name.
 * @property {string} url - Verified HTTPS destination.
 */

/**
 * Public Discord artwork and tooltip.
 *
 * @typedef {object} CardAssets
 * @property {string} large_image - Image URL or application key.
 * @property {string} [large_text] - Workload or pose description.
 */

/**
 * Watching activity sent to Discord Desktop.
 *
 * @typedef {object} Card
 * @property {3} type - Watching only.
 * @property {string} details - Public labels and anonymous group counts.
 * @property {string} [state] - Aggregate workload.
 * @property {1} [status_display_type] - Request state in member lists.
 * @property {Button[]} [buttons] - At most two public actions.
 * @property {CardAssets} [assets] - Optional pet image.
 * @property {string} [details_url] - URL for an unambiguous single project.
 * @property {StartTime} [timestamps] - Elapsed clock without an end time.
 */

/**
 * Discord IPC clock.
 *
 * @typedef {object} StartTime
 * @property {number} start - Unix seconds.
 */

/**
 * Sanitized Discord reply safe for local health diagnostics.
 *
 * @typedef {object} Acknowledgment
 * @property {number} [type] - Echoed activity type.
 * @property {boolean} proxy - External media proxy accepted.
 * @property {string} [imageId] - Numeric public application asset ID.
 * @property {boolean} hasImage - Image was present.
 * @property {boolean} [displayMatched] - Display mode matched.
 * @property {boolean} [tooltipMatched] - Hover text matched.
 * @property {boolean} [stateMatched] - Aggregate text matched.
 * @property {boolean} [startMatched] - Elapsed start matched.
 * @property {boolean} [detailsLinkMatched] - Details link matched.
 * @property {number} [buttonCount] - Buttons received.
 * @property {number} [urlCount] - Button URLs received.
 * @property {boolean} hasButtons - Button list was nonempty.
 * @property {boolean} hasURLs - URL list was nonempty.
 */

/**
 * Expected fields and callbacks for one outstanding IPC request.
 *
 * @typedef {object} Pending
 * @property {string} [nonce] - Request correlation ID.
 * @property {number} [start] - Requested start in seconds.
 * @property {string} [link] - Expected details URL.
 * @property {number} [display] - Requested display mode.
 * @property {string} [tooltip] - Expected hover text.
 * @property {string} [state] - Expected state text.
 * @property {ResolveAck} resolve - Complete a matched reply.
 * @property {RejectAck} reject - Fail a pending request.
 */

/**
 * Single worker observation.
 *
 * @typedef {object} Sample
 * @property {string} history - Local source availability.
 * @property {Card|null} card - Current activity or idle.
 */

/**
 * Non-publishing command result.
 *
 * @typedef {object} Diagnostics
 * @property {boolean} configured - Application ID passes syntax checks.
 * @property {string} history - Local source availability.
 * @property {string} activity - Session count or idle.
 */

/**
 * Public API fields used for visibility checks.
 *
 * @typedef {object} Repository
 * @property {string} full_name - Canonical owner and repository.
 * @property {boolean} private - Private flag.
 * @property {string} visibility - GitHub visibility.
 */

/** @typedef {Settings & {applicationId:string}} ConfiguredSettings */

/** @typedef {Pick<Observation, 'id'|'project'|'git'>} StoredSession */

/** @typedef {Projects & {sessions: number}} Summary */

/** @typedef {(ack: Acknowledgment) => void} ResolveAck */

/** @typedef {(error: Error) => void} RejectAck */

/** @typedef {{v: 1, client_id: string}} Handshake */

/** @typedef {{cmd: 'SET_ACTIVITY', args: {pid: number, activity: Card|null}, nonce: string}} SetActivity */

/** @typedef {{clientInfo: {name:string, title:string, version:string}} | {limit:number} | {threadId:string, includeTurns:false}} ServerParams */

/** @typedef {'initialize' | 'thread/loaded/list' | 'thread/read'} ServerMethod */

/** @typedef {{ok:boolean, headers: {get:(name:string)=>string|null|undefined}, json: () => unknown}} CatalogueResponse */

/** @typedef {(url:string, options: {signal:AbortSignal, redirect:'error'}) => CatalogueResponse|Promise<CatalogueResponse>} CatalogueRequest */

/** @typedef {{owner:string,until:number,repos:Map<string,string>}} CatalogueCache */

export {};
