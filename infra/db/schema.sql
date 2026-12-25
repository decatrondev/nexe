--
-- PostgreSQL database dump
--


-- Dumped from database version 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)
-- Dumped by pg_dump version 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: cleanup_old_status_checks(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_old_status_checks() RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
    DELETE FROM status_checks WHERE checked_at < NOW() - INTERVAL '91 days';
END;
$$;


--
-- Name: messages_search_trigger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.messages_search_trigger() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.search_vector := to_tsvector('english', COALESCE(NEW.content, ''));
    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id uuid NOT NULL,
    filename character varying(255) NOT NULL,
    url character varying(500) NOT NULL,
    content_type character varying(100),
    size_bytes bigint NOT NULL,
    width integer,
    height integer,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: automod_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.automod_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    type character varying(30) NOT NULL,
    enabled boolean DEFAULT true,
    config jsonb NOT NULL,
    action character varying(20) NOT NULL,
    action_duration_seconds integer,
    exempt_roles uuid[] DEFAULT '{}'::uuid[],
    exempt_channels uuid[] DEFAULT '{}'::uuid[],
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: badges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.badges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(50) NOT NULL,
    description text,
    icon_url character varying(500) NOT NULL,
    type character varying(20) NOT NULL,
    guild_id uuid,
    requirement jsonb,
    tier_required character varying(20) DEFAULT 'free'::character varying,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: bans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bans (
    guild_id uuid NOT NULL,
    user_id uuid NOT NULL,
    banned_by uuid NOT NULL,
    reason text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: bot_applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bot_applications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    icon_url character varying(500),
    client_id character varying(64) NOT NULL,
    client_secret_hash character varying(255) NOT NULL,
    redirect_uris text[] NOT NULL,
    scopes text[] NOT NULL,
    bot_user_id uuid,
    public boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: channel_overrides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.channel_overrides (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel_id uuid NOT NULL,
    target_type character varying(10) NOT NULL,
    target_id uuid NOT NULL,
    allow bigint DEFAULT 0 NOT NULL,
    deny bigint DEFAULT 0 NOT NULL
);


--
-- Name: channels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    category_id uuid,
    name character varying(100) NOT NULL,
    topic text,
    type character varying(20) DEFAULT 'text'::character varying NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    slowmode_seconds integer DEFAULT 0,
    nsfw boolean DEFAULT false,
    is_sub_only boolean DEFAULT false,
    is_live_channel boolean DEFAULT false,
    last_message_id uuid,
    last_message_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: dm_channels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type character varying(20) DEFAULT 'dm'::character varying NOT NULL,
    name character varying(100),
    icon_url character varying(500),
    owner_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT dm_channels_type_check CHECK (((type)::text = ANY (ARRAY[('dm'::character varying)::text, ('group_dm'::character varying)::text])))
);


--
-- Name: dm_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel_id uuid NOT NULL,
    author_id uuid NOT NULL,
    content text DEFAULT ''::text NOT NULL,
    type character varying(20) DEFAULT 'default'::character varying NOT NULL,
    reply_to_id uuid,
    embeds jsonb DEFAULT '[]'::jsonb,
    attachments jsonb DEFAULT '[]'::jsonb,
    mention_everyone boolean DEFAULT false,
    edited_at timestamp with time zone,
    deleted boolean DEFAULT false,
    pinned boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: dm_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_participants (
    channel_id uuid NOT NULL,
    user_id uuid NOT NULL,
    closed boolean DEFAULT false,
    joined_at timestamp with time zone DEFAULT now(),
    is_request boolean DEFAULT false,
    pinned boolean DEFAULT false
);


--
-- Name: dm_reactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_reactions (
    message_id uuid NOT NULL,
    user_id uuid NOT NULL,
    emoji text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: dm_read_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_read_states (
    user_id uuid NOT NULL,
    channel_id uuid NOT NULL,
    last_read_message_id uuid,
    last_read_at timestamp with time zone DEFAULT now()
);


--
-- Name: dm_reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    channel_id uuid NOT NULL,
    message_id uuid NOT NULL,
    remind_at timestamp with time zone NOT NULL,
    fired boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: dm_scheduled_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_scheduled_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel_id uuid NOT NULL,
    author_id uuid NOT NULL,
    content text NOT NULL,
    send_at timestamp with time zone NOT NULL,
    sent boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: email_verification; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_verification (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(255) NOT NULL,
    code character varying(6) NOT NULL,
    attempts integer DEFAULT 0,
    expires_at timestamp with time zone NOT NULL,
    used boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: emojis; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emojis (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    name character varying(32) NOT NULL,
    url character varying(500) NOT NULL,
    animated boolean DEFAULT false,
    uploaded_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: friend_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.friend_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name character varying(50) NOT NULL,
    color character varying(7),
    "position" integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: friend_category_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.friend_category_members (
    category_id uuid NOT NULL,
    friend_user_id uuid NOT NULL
);


--
-- Name: guild_event_rsvps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guild_event_rsvps (
    event_id uuid NOT NULL,
    user_id uuid NOT NULL,
    status character varying(20) DEFAULT 'interested'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: guild_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guild_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    creator_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    location character varying(255) DEFAULT ''::character varying NOT NULL,
    start_time timestamp with time zone NOT NULL,
    end_time timestamp with time zone,
    image_url text,
    status character varying(20) DEFAULT 'scheduled'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: guild_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guild_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    user_id uuid NOT NULL,
    nickname character varying(64),
    joined_at timestamp with time zone DEFAULT now(),
    muted boolean DEFAULT false,
    muted_until timestamp with time zone,
    deaf boolean DEFAULT false,
    allow_dms boolean DEFAULT true
);


--
-- Name: guilds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guilds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    icon_url character varying(500),
    banner_url character varying(500),
    owner_id uuid NOT NULL,
    is_streamer_server boolean DEFAULT false,
    streamer_twitch_id character varying(50),
    region character varying(20) DEFAULT 'auto'::character varying,
    default_notifications character varying(20) DEFAULT 'mentions'::character varying,
    verification_level integer DEFAULT 0,
    member_count integer DEFAULT 0,
    max_members integer DEFAULT 500000,
    features jsonb DEFAULT '[]'::jsonb,
    vanity_url character varying(50),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    bridge_channel_id uuid,
    system_channel_id uuid,
    accent_color character varying(7),
    discoverable boolean DEFAULT false NOT NULL,
    category character varying(32) DEFAULT ''::character varying NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL
);


--
-- Name: invites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invites (
    code character varying(12) NOT NULL,
    guild_id uuid NOT NULL,
    channel_id uuid NOT NULL,
    inviter_id uuid NOT NULL,
    max_uses integer,
    uses integer DEFAULT 0,
    max_age_seconds integer,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: member_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.member_roles (
    member_id uuid NOT NULL,
    role_id uuid NOT NULL,
    assigned_by uuid,
    assigned_at timestamp with time zone DEFAULT now()
);


--
-- Name: message_edits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_edits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id uuid NOT NULL,
    old_content text NOT NULL,
    edited_at timestamp with time zone DEFAULT now()
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel_id uuid NOT NULL,
    author_id uuid,
    content text,
    type character varying(20) DEFAULT 'default'::character varying,
    reply_to_id uuid,
    thread_id uuid,
    edited_at timestamp with time zone,
    deleted boolean DEFAULT false,
    deleted_at timestamp with time zone,
    pinned boolean DEFAULT false,
    pinned_at timestamp with time zone,
    pinned_by uuid,
    embeds jsonb DEFAULT '[]'::jsonb,
    mention_everyone boolean DEFAULT false,
    mention_roles uuid[] DEFAULT '{}'::uuid[],
    search_vector tsvector,
    created_at timestamp with time zone DEFAULT now(),
    bridge_source character varying(20),
    bridge_author character varying(100),
    bridge_author_id character varying(100)
);


--
-- Name: moderation_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.moderation_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    moderator_id uuid NOT NULL,
    target_id uuid NOT NULL,
    action character varying(20) NOT NULL,
    reason text,
    duration_seconds integer,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: nexe_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nexe_migrations (
    filename text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notification_preferences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_preferences (
    user_id uuid NOT NULL,
    guild_id uuid NOT NULL,
    channel_id uuid,
    level character varying(20) DEFAULT 'mentions'::character varying NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    type character varying(30) NOT NULL,
    guild_id uuid NOT NULL,
    channel_id uuid NOT NULL,
    message_id uuid,
    author_id uuid,
    content text DEFAULT ''::text NOT NULL,
    read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: poll_options; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.poll_options (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    poll_id uuid NOT NULL,
    text text NOT NULL,
    "position" integer DEFAULT 0 NOT NULL
);


--
-- Name: poll_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.poll_votes (
    option_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: polls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.polls (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel_id uuid NOT NULL,
    message_id uuid NOT NULL,
    question text NOT NULL,
    allow_multiple boolean DEFAULT false NOT NULL,
    anonymous boolean DEFAULT false NOT NULL,
    expires_at timestamp with time zone,
    closed boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: profile_activity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profile_activity (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    type character varying(30) NOT NULL,
    data jsonb NOT NULL,
    public boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    user_id uuid NOT NULL,
    display_name character varying(64),
    bio text,
    avatar_url character varying(500),
    banner_url character varying(500),
    accent_color character varying(7),
    background_url character varying(500),
    layout jsonb DEFAULT '{}'::jsonb,
    social_links jsonb DEFAULT '[]'::jsonb,
    featured_clips jsonb DEFAULT '[]'::jsonb,
    stream_schedule jsonb DEFAULT '{}'::jsonb,
    visibility jsonb DEFAULT '{}'::jsonb,
    level integer DEFAULT 1,
    total_xp bigint DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: reactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reactions (
    message_id uuid NOT NULL,
    user_id uuid NOT NULL,
    emoji character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: read_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.read_states (
    user_id uuid NOT NULL,
    channel_id uuid NOT NULL,
    last_read_message_id uuid,
    last_read_at timestamp with time zone DEFAULT now()
);


--
-- Name: recovery_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recovery_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    code character varying(72) NOT NULL,
    used boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: relationships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.relationships (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    target_id uuid NOT NULL,
    type character varying(20) NOT NULL,
    note text DEFAULT ''::text,
    is_favorite boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT relationships_type_check CHECK (((type)::text = ANY (ARRAY[('pending'::character varying)::text, ('friend'::character varying)::text, ('blocked'::character varying)::text])))
);


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    color character varying(7),
    icon_url character varying(500),
    "position" integer DEFAULT 0 NOT NULL,
    permissions bigint DEFAULT 0 NOT NULL,
    mentionable boolean DEFAULT false,
    hoisted boolean DEFAULT false,
    is_default boolean DEFAULT false,
    is_auto boolean DEFAULT false,
    auto_source character varying(20),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: scheduled_deletions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scheduled_deletions (
    user_id uuid NOT NULL,
    reason character varying(255) DEFAULT 'user_request'::character varying NOT NULL,
    scheduled_at timestamp with time zone DEFAULT now() NOT NULL,
    delete_after timestamp with time zone DEFAULT (now() + '14 days'::interval) NOT NULL,
    cancelled boolean DEFAULT false NOT NULL
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version bigint NOT NULL,
    dirty boolean NOT NULL
);


--
-- Name: schema_migrations_guilds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations_guilds (
    version bigint NOT NULL,
    dirty boolean NOT NULL
);


--
-- Name: schema_migrations_messaging; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations_messaging (
    version bigint NOT NULL,
    dirty boolean NOT NULL
);


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    refresh_token_hash character varying(255) NOT NULL,
    device_name character varying(100),
    ip_address inet,
    user_agent text,
    last_used_at timestamp with time zone DEFAULT now(),
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: status_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.status_checks (
    id bigint NOT NULL,
    service character varying(30) NOT NULL,
    status character varying(10) NOT NULL,
    latency_ms integer DEFAULT 0 NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: status_checks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.status_checks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: status_checks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.status_checks_id_seq OWNED BY public.status_checks.id;


--
-- Name: status_incidents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.status_incidents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title character varying(200) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    status character varying(20) DEFAULT 'investigating'::character varying NOT NULL,
    severity character varying(20) DEFAULT 'minor'::character varying NOT NULL,
    affected_services text[] DEFAULT '{}'::text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: sticker_packs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sticker_packs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    name character varying(32) NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: stickers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.stickers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pack_id uuid NOT NULL,
    guild_id uuid NOT NULL,
    name character varying(32) NOT NULL,
    url text NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    uploaded_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tier_limits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tier_limits (
    tier character varying(20) NOT NULL,
    max_owned_guilds integer NOT NULL,
    max_emojis_per_guild integer NOT NULL,
    max_upload_bytes bigint NOT NULL,
    voice_bitrate integer NOT NULL,
    animated_avatar boolean NOT NULL,
    animated_banner boolean NOT NULL,
    chat_bridge_channels integer NOT NULL,
    analytics_days integer NOT NULL,
    max_active_threads integer NOT NULL,
    search_history_days integer NOT NULL,
    server_boosts integer NOT NULL,
    watch_party boolean DEFAULT false NOT NULL,
    priority_support boolean DEFAULT false NOT NULL,
    max_stickers_per_guild integer DEFAULT 20 NOT NULL,
    screen_share_quality character varying(20) DEFAULT '720p30'::character varying NOT NULL,
    video_banner boolean DEFAULT false NOT NULL,
    max_message_length integer DEFAULT 2000 NOT NULL,
    max_bio_length integer DEFAULT 300 NOT NULL,
    max_social_links integer DEFAULT 5 NOT NULL,
    max_badges_visible integer DEFAULT 5 NOT NULL,
    max_clips_showcase integer DEFAULT 4 NOT NULL,
    profile_effects boolean DEFAULT false NOT NULL,
    profile_music boolean DEFAULT false NOT NULL,
    custom_css boolean DEFAULT false NOT NULL,
    drag_drop_layout boolean DEFAULT false NOT NULL,
    custom_background boolean DEFAULT false NOT NULL,
    featured_servers integer DEFAULT 0 NOT NULL,
    vanity_slug boolean DEFAULT false NOT NULL,
    visitor_counter boolean DEFAULT false NOT NULL,
    upload_storage_bytes bigint DEFAULT 52428800 NOT NULL
);


--
-- Name: user_badges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_badges (
    user_id uuid NOT NULL,
    badge_id uuid NOT NULL,
    displayed boolean DEFAULT false,
    display_order integer DEFAULT 0,
    earned_at timestamp with time zone DEFAULT now()
);


--
-- Name: user_privacy_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_privacy_settings (
    user_id uuid NOT NULL,
    who_can_dm character varying(20) DEFAULT 'everyone'::character varying NOT NULL,
    who_can_friend character varying(20) DEFAULT 'everyone'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT user_privacy_settings_who_can_dm_check CHECK (((who_can_dm)::text = ANY (ARRAY[('everyone'::character varying)::text, ('server_members'::character varying)::text, ('friends'::character varying)::text]))),
    CONSTRAINT user_privacy_settings_who_can_friend_check CHECK (((who_can_friend)::text = ANY (ARRAY[('everyone'::character varying)::text, ('friends_of_friends'::character varying)::text, ('nobody'::character varying)::text])))
);


--
-- Name: user_tiers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_tiers (
    user_id uuid NOT NULL,
    tier character varying(20) DEFAULT 'free'::character varying NOT NULL,
    started_at timestamp with time zone,
    expires_at timestamp with time zone,
    payment_provider character varying(20),
    payment_id character varying(255),
    auto_renew boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    username character varying(32) NOT NULL,
    email character varying(255) NOT NULL,
    email_verified boolean DEFAULT false,
    password_hash character varying(255),
    totp_secret character varying(255),
    totp_enabled boolean DEFAULT false,
    recovery_codes jsonb,
    twitch_id character varying(50),
    twitch_login character varying(50),
    twitch_display_name character varying(50),
    twitch_access_token text,
    twitch_refresh_token text,
    twitch_token_expires_at timestamp with time zone,
    status character varying(20) DEFAULT 'offline'::character varying,
    custom_status_text character varying(128),
    custom_status_emoji character varying(64),
    locale character varying(5) DEFAULT 'en'::character varying,
    flags bigint DEFAULT 0,
    disabled boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: webhooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhooks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    guild_id uuid NOT NULL,
    channel_id uuid NOT NULL,
    creator_id uuid NOT NULL,
    name character varying(80) NOT NULL,
    avatar_url text,
    token character varying(64) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: status_checks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.status_checks ALTER COLUMN id SET DEFAULT nextval('public.status_checks_id_seq'::regclass);


--
-- Name: attachments attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_pkey PRIMARY KEY (id);


--
-- Name: automod_rules automod_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automod_rules
    ADD CONSTRAINT automod_rules_pkey PRIMARY KEY (id);


--
-- Name: badges badges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.badges
    ADD CONSTRAINT badges_pkey PRIMARY KEY (id);


--
-- Name: bans bans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bans
    ADD CONSTRAINT bans_pkey PRIMARY KEY (guild_id, user_id);


--
-- Name: bot_applications bot_applications_client_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bot_applications
    ADD CONSTRAINT bot_applications_client_id_key UNIQUE (client_id);


--
-- Name: bot_applications bot_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bot_applications
    ADD CONSTRAINT bot_applications_pkey PRIMARY KEY (id);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);


--
-- Name: channel_overrides channel_overrides_channel_id_target_type_target_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_overrides
    ADD CONSTRAINT channel_overrides_channel_id_target_type_target_id_key UNIQUE (channel_id, target_type, target_id);


--
-- Name: channel_overrides channel_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_overrides
    ADD CONSTRAINT channel_overrides_pkey PRIMARY KEY (id);


--
-- Name: channels channels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_pkey PRIMARY KEY (id);


--
-- Name: dm_channels dm_channels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_channels
    ADD CONSTRAINT dm_channels_pkey PRIMARY KEY (id);


--
-- Name: dm_messages dm_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_messages
    ADD CONSTRAINT dm_messages_pkey PRIMARY KEY (id);


--
-- Name: dm_participants dm_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_participants
    ADD CONSTRAINT dm_participants_pkey PRIMARY KEY (channel_id, user_id);


--
-- Name: dm_reactions dm_reactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_reactions
    ADD CONSTRAINT dm_reactions_pkey PRIMARY KEY (message_id, user_id, emoji);


--
-- Name: dm_read_states dm_read_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_read_states
    ADD CONSTRAINT dm_read_states_pkey PRIMARY KEY (user_id, channel_id);


--
-- Name: dm_reminders dm_reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_reminders
    ADD CONSTRAINT dm_reminders_pkey PRIMARY KEY (id);


--
-- Name: dm_scheduled_messages dm_scheduled_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_scheduled_messages
    ADD CONSTRAINT dm_scheduled_messages_pkey PRIMARY KEY (id);


--
-- Name: email_verification email_verification_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_verification
    ADD CONSTRAINT email_verification_pkey PRIMARY KEY (id);


--
-- Name: emojis emojis_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emojis
    ADD CONSTRAINT emojis_pkey PRIMARY KEY (id);


--
-- Name: friend_categories friend_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_categories
    ADD CONSTRAINT friend_categories_pkey PRIMARY KEY (id);


--
-- Name: friend_category_members friend_category_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_category_members
    ADD CONSTRAINT friend_category_members_pkey PRIMARY KEY (category_id, friend_user_id);


--
-- Name: guild_event_rsvps guild_event_rsvps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guild_event_rsvps
    ADD CONSTRAINT guild_event_rsvps_pkey PRIMARY KEY (event_id, user_id);


--
-- Name: guild_events guild_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guild_events
    ADD CONSTRAINT guild_events_pkey PRIMARY KEY (id);


--
-- Name: guild_members guild_members_guild_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guild_members
    ADD CONSTRAINT guild_members_guild_id_user_id_key UNIQUE (guild_id, user_id);


--
-- Name: guild_members guild_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guild_members
    ADD CONSTRAINT guild_members_pkey PRIMARY KEY (id);


--
-- Name: guilds guilds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guilds
    ADD CONSTRAINT guilds_pkey PRIMARY KEY (id);


--
-- Name: guilds guilds_vanity_url_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guilds
    ADD CONSTRAINT guilds_vanity_url_key UNIQUE (vanity_url);


--
-- Name: invites invites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_pkey PRIMARY KEY (code);


--
-- Name: member_roles member_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.member_roles
    ADD CONSTRAINT member_roles_pkey PRIMARY KEY (member_id, role_id);


--
-- Name: message_edits message_edits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_edits
    ADD CONSTRAINT message_edits_pkey PRIMARY KEY (id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: moderation_logs moderation_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_logs
    ADD CONSTRAINT moderation_logs_pkey PRIMARY KEY (id);


--
-- Name: nexe_migrations nexe_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nexe_migrations
    ADD CONSTRAINT nexe_migrations_pkey PRIMARY KEY (filename);


--
-- Name: notification_preferences notification_preferences_user_id_guild_id_channel_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_preferences
    ADD CONSTRAINT notification_preferences_user_id_guild_id_channel_id_key UNIQUE (user_id, guild_id, channel_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: poll_options poll_options_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.poll_options
    ADD CONSTRAINT poll_options_pkey PRIMARY KEY (id);


--
-- Name: poll_votes poll_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.poll_votes
    ADD CONSTRAINT poll_votes_pkey PRIMARY KEY (option_id, user_id);


--
-- Name: polls polls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.polls
    ADD CONSTRAINT polls_pkey PRIMARY KEY (id);


--
-- Name: profile_activity profile_activity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_activity
    ADD CONSTRAINT profile_activity_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (user_id);


--
-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: reactions reactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reactions
    ADD CONSTRAINT reactions_pkey PRIMARY KEY (message_id, user_id, emoji);


--
-- Name: read_states read_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.read_states
    ADD CONSTRAINT read_states_pkey PRIMARY KEY (user_id, channel_id);


--
-- Name: recovery_codes recovery_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_codes
    ADD CONSTRAINT recovery_codes_pkey PRIMARY KEY (id);


--
-- Name: relationships relationships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.relationships
    ADD CONSTRAINT relationships_pkey PRIMARY KEY (id);


--
-- Name: relationships relationships_user_id_target_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.relationships
    ADD CONSTRAINT relationships_user_id_target_id_key UNIQUE (user_id, target_id);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: scheduled_deletions scheduled_deletions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scheduled_deletions
    ADD CONSTRAINT scheduled_deletions_pkey PRIMARY KEY (user_id);


--
-- Name: schema_migrations_guilds schema_migrations_guilds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations_guilds
    ADD CONSTRAINT schema_migrations_guilds_pkey PRIMARY KEY (version);


--
-- Name: schema_migrations_messaging schema_migrations_messaging_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations_messaging
    ADD CONSTRAINT schema_migrations_messaging_pkey PRIMARY KEY (version);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: status_checks status_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.status_checks
    ADD CONSTRAINT status_checks_pkey PRIMARY KEY (id);


--
-- Name: status_incidents status_incidents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.status_incidents
    ADD CONSTRAINT status_incidents_pkey PRIMARY KEY (id);


--
-- Name: sticker_packs sticker_packs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sticker_packs
    ADD CONSTRAINT sticker_packs_pkey PRIMARY KEY (id);


--
-- Name: stickers stickers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stickers
    ADD CONSTRAINT stickers_pkey PRIMARY KEY (id);


--
-- Name: tier_limits tier_limits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tier_limits
    ADD CONSTRAINT tier_limits_pkey PRIMARY KEY (tier);


--
-- Name: user_badges user_badges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_badges
    ADD CONSTRAINT user_badges_pkey PRIMARY KEY (user_id, badge_id);


--
-- Name: user_privacy_settings user_privacy_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_privacy_settings
    ADD CONSTRAINT user_privacy_settings_pkey PRIMARY KEY (user_id);


--
-- Name: user_tiers user_tiers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_tiers
    ADD CONSTRAINT user_tiers_pkey PRIMARY KEY (user_id);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_twitch_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_twitch_id_key UNIQUE (twitch_id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: webhooks webhooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhooks
    ADD CONSTRAINT webhooks_pkey PRIMARY KEY (id);


--
-- Name: webhooks webhooks_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhooks
    ADD CONSTRAINT webhooks_token_key UNIQUE (token);


--
-- Name: idx_activity_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_activity_user ON public.profile_activity USING btree (user_id, created_at DESC);


--
-- Name: idx_attachments_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attachments_message ON public.attachments USING btree (message_id);


--
-- Name: idx_automod_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_automod_guild ON public.automod_rules USING btree (guild_id);


--
-- Name: idx_categories_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_categories_guild ON public.categories USING btree (guild_id);


--
-- Name: idx_channel_overrides_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_channel_overrides_channel ON public.channel_overrides USING btree (channel_id);


--
-- Name: idx_channels_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_channels_guild ON public.channels USING btree (guild_id);


--
-- Name: idx_dm_messages_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_messages_author ON public.dm_messages USING btree (author_id);


--
-- Name: idx_dm_messages_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_messages_channel ON public.dm_messages USING btree (channel_id, created_at DESC);


--
-- Name: idx_dm_participants_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_participants_user ON public.dm_participants USING btree (user_id);


--
-- Name: idx_dm_reactions_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_reactions_message ON public.dm_reactions USING btree (message_id);


--
-- Name: idx_dm_reminders_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_reminders_pending ON public.dm_reminders USING btree (remind_at) WHERE (fired = false);


--
-- Name: idx_dm_scheduled_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dm_scheduled_pending ON public.dm_scheduled_messages USING btree (send_at) WHERE (sent = false);


--
-- Name: idx_edits_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_edits_message ON public.message_edits USING btree (message_id);


--
-- Name: idx_emojis_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emojis_guild ON public.emojis USING btree (guild_id);


--
-- Name: idx_friend_categories_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_friend_categories_user ON public.friend_categories USING btree (user_id);


--
-- Name: idx_guild_event_rsvps_event; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guild_event_rsvps_event ON public.guild_event_rsvps USING btree (event_id);


--
-- Name: idx_guild_events_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guild_events_guild ON public.guild_events USING btree (guild_id);


--
-- Name: idx_guild_events_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guild_events_start ON public.guild_events USING btree (start_time) WHERE ((status)::text = 'scheduled'::text);


--
-- Name: idx_guilds_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guilds_category ON public.guilds USING btree (category) WHERE ((discoverable = true) AND ((category)::text <> ''::text));


--
-- Name: idx_guilds_discoverable; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guilds_discoverable ON public.guilds USING btree (discoverable) WHERE (discoverable = true);


--
-- Name: idx_guilds_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guilds_owner ON public.guilds USING btree (owner_id);


--
-- Name: idx_guilds_search; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guilds_search ON public.guilds USING gin (to_tsvector('english'::regconfig, (((name)::text || ' '::text) || COALESCE(description, ''::text)))) WHERE (discoverable = true);


--
-- Name: idx_guilds_tags; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guilds_tags ON public.guilds USING gin (tags) WHERE (discoverable = true);


--
-- Name: idx_guilds_vanity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guilds_vanity ON public.guilds USING btree (vanity_url) WHERE (vanity_url IS NOT NULL);


--
-- Name: idx_members_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_members_guild ON public.guild_members USING btree (guild_id);


--
-- Name: idx_members_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_members_user ON public.guild_members USING btree (user_id);


--
-- Name: idx_messages_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_author ON public.messages USING btree (author_id);


--
-- Name: idx_messages_bridge; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_bridge ON public.messages USING btree (bridge_source) WHERE (bridge_source IS NOT NULL);


--
-- Name: idx_messages_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_channel ON public.messages USING btree (channel_id, created_at DESC);


--
-- Name: idx_messages_reply; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_reply ON public.messages USING btree (reply_to_id) WHERE (reply_to_id IS NOT NULL);


--
-- Name: idx_messages_search; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_search ON public.messages USING gin (search_vector);


--
-- Name: idx_messages_thread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_thread ON public.messages USING btree (thread_id) WHERE (thread_id IS NOT NULL);


--
-- Name: idx_modlogs_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_modlogs_guild ON public.moderation_logs USING btree (guild_id, created_at DESC);


--
-- Name: idx_notif_pref_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_notif_pref_guild ON public.notification_preferences USING btree (user_id, guild_id) WHERE (channel_id IS NULL);


--
-- Name: idx_notifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id, created_at DESC);


--
-- Name: idx_notifications_user_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user_unread ON public.notifications USING btree (user_id) WHERE (read = false);


--
-- Name: idx_poll_options_poll; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_poll_options_poll ON public.poll_options USING btree (poll_id);


--
-- Name: idx_poll_votes_option; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_poll_votes_option ON public.poll_votes USING btree (option_id);


--
-- Name: idx_polls_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_polls_channel ON public.polls USING btree (channel_id);


--
-- Name: idx_polls_message; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_polls_message ON public.polls USING btree (message_id);


--
-- Name: idx_push_subscriptions_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subscriptions_user ON public.push_subscriptions USING btree (user_id);


--
-- Name: idx_read_states_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_read_states_user ON public.read_states USING btree (user_id);


--
-- Name: idx_recovery_codes_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_recovery_codes_user ON public.recovery_codes USING btree (user_id);


--
-- Name: idx_relationships_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_relationships_target ON public.relationships USING btree (target_id);


--
-- Name: idx_relationships_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_relationships_type ON public.relationships USING btree (user_id, type);


--
-- Name: idx_relationships_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_relationships_user ON public.relationships USING btree (user_id);


--
-- Name: idx_roles_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_roles_guild ON public.roles USING btree (guild_id);


--
-- Name: idx_scheduled_deletions_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scheduled_deletions_pending ON public.scheduled_deletions USING btree (delete_after) WHERE (cancelled = false);


--
-- Name: idx_sessions_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sessions_expires ON public.sessions USING btree (expires_at);


--
-- Name: idx_sessions_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sessions_user ON public.sessions USING btree (user_id);


--
-- Name: idx_status_checks_service_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_status_checks_service_time ON public.status_checks USING btree (service, checked_at DESC);


--
-- Name: idx_sticker_packs_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sticker_packs_guild ON public.sticker_packs USING btree (guild_id);


--
-- Name: idx_stickers_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_stickers_guild ON public.stickers USING btree (guild_id);


--
-- Name: idx_stickers_pack; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_stickers_pack ON public.stickers USING btree (pack_id);


--
-- Name: idx_users_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_email ON public.users USING btree (email);


--
-- Name: idx_users_twitch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_twitch ON public.users USING btree (twitch_id) WHERE (twitch_id IS NOT NULL);


--
-- Name: idx_verify_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_verify_email ON public.email_verification USING btree (email, expires_at);


--
-- Name: idx_webhooks_channel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhooks_channel ON public.webhooks USING btree (channel_id);


--
-- Name: idx_webhooks_guild; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhooks_guild ON public.webhooks USING btree (guild_id);


--
-- Name: idx_webhooks_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhooks_token ON public.webhooks USING btree (token);


--
-- Name: messages trg_messages_search; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_messages_search BEFORE INSERT OR UPDATE OF content ON public.messages FOR EACH ROW EXECUTE FUNCTION public.messages_search_trigger();


--
-- Name: attachments attachments_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE CASCADE;


--
-- Name: automod_rules automod_rules_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.automod_rules
    ADD CONSTRAINT automod_rules_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: bans bans_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bans
    ADD CONSTRAINT bans_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: bot_applications bot_applications_bot_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bot_applications
    ADD CONSTRAINT bot_applications_bot_user_id_fkey FOREIGN KEY (bot_user_id) REFERENCES public.users(id);


--
-- Name: bot_applications bot_applications_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bot_applications
    ADD CONSTRAINT bot_applications_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: categories categories_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: channel_overrides channel_overrides_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channel_overrides
    ADD CONSTRAINT channel_overrides_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.channels(id) ON DELETE CASCADE;


--
-- Name: channels channels_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE SET NULL;


--
-- Name: channels channels_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: dm_messages dm_messages_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_messages
    ADD CONSTRAINT dm_messages_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.dm_channels(id) ON DELETE CASCADE;


--
-- Name: dm_participants dm_participants_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_participants
    ADD CONSTRAINT dm_participants_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.dm_channels(id) ON DELETE CASCADE;


--
-- Name: dm_reactions dm_reactions_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_reactions
    ADD CONSTRAINT dm_reactions_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.dm_messages(id) ON DELETE CASCADE;


--
-- Name: dm_read_states dm_read_states_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_read_states
    ADD CONSTRAINT dm_read_states_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.dm_channels(id) ON DELETE CASCADE;


--
-- Name: dm_reminders dm_reminders_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_reminders
    ADD CONSTRAINT dm_reminders_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.dm_channels(id) ON DELETE CASCADE;


--
-- Name: dm_scheduled_messages dm_scheduled_messages_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_scheduled_messages
    ADD CONSTRAINT dm_scheduled_messages_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.dm_channels(id) ON DELETE CASCADE;


--
-- Name: emojis emojis_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emojis
    ADD CONSTRAINT emojis_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: friend_category_members friend_category_members_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_category_members
    ADD CONSTRAINT friend_category_members_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.friend_categories(id) ON DELETE CASCADE;


--
-- Name: guild_event_rsvps guild_event_rsvps_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guild_event_rsvps
    ADD CONSTRAINT guild_event_rsvps_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.guild_events(id) ON DELETE CASCADE;


--
-- Name: guild_events guild_events_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guild_events
    ADD CONSTRAINT guild_events_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: guild_members guild_members_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guild_members
    ADD CONSTRAINT guild_members_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: guilds guilds_system_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guilds
    ADD CONSTRAINT guilds_system_channel_id_fkey FOREIGN KEY (system_channel_id) REFERENCES public.channels(id) ON DELETE SET NULL;


--
-- Name: invites invites_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.channels(id) ON DELETE CASCADE;


--
-- Name: invites invites_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invites
    ADD CONSTRAINT invites_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: member_roles member_roles_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.member_roles
    ADD CONSTRAINT member_roles_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.guild_members(id) ON DELETE CASCADE;


--
-- Name: member_roles member_roles_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.member_roles
    ADD CONSTRAINT member_roles_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: message_edits message_edits_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_edits
    ADD CONSTRAINT message_edits_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE CASCADE;


--
-- Name: moderation_logs moderation_logs_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_logs
    ADD CONSTRAINT moderation_logs_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: poll_options poll_options_poll_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.poll_options
    ADD CONSTRAINT poll_options_poll_id_fkey FOREIGN KEY (poll_id) REFERENCES public.polls(id) ON DELETE CASCADE;


--
-- Name: poll_votes poll_votes_option_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.poll_votes
    ADD CONSTRAINT poll_votes_option_id_fkey FOREIGN KEY (option_id) REFERENCES public.poll_options(id) ON DELETE CASCADE;


--
-- Name: polls polls_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.polls
    ADD CONSTRAINT polls_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE CASCADE;


--
-- Name: profile_activity profile_activity_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profile_activity
    ADD CONSTRAINT profile_activity_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: reactions reactions_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reactions
    ADD CONSTRAINT reactions_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE CASCADE;


--
-- Name: recovery_codes recovery_codes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_codes
    ADD CONSTRAINT recovery_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: roles roles_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: scheduled_deletions scheduled_deletions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scheduled_deletions
    ADD CONSTRAINT scheduled_deletions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: sticker_packs sticker_packs_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sticker_packs
    ADD CONSTRAINT sticker_packs_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: stickers stickers_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stickers
    ADD CONSTRAINT stickers_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- Name: stickers stickers_pack_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.stickers
    ADD CONSTRAINT stickers_pack_id_fkey FOREIGN KEY (pack_id) REFERENCES public.sticker_packs(id) ON DELETE CASCADE;


--
-- Name: user_badges user_badges_badge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_badges
    ADD CONSTRAINT user_badges_badge_id_fkey FOREIGN KEY (badge_id) REFERENCES public.badges(id) ON DELETE CASCADE;


--
-- Name: user_badges user_badges_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_badges
    ADD CONSTRAINT user_badges_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_tiers user_tiers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_tiers
    ADD CONSTRAINT user_tiers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: webhooks webhooks_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhooks
    ADD CONSTRAINT webhooks_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


