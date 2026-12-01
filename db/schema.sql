\restrict dbmate

-- Dumped from database version 17.12 (Debian 17.12-1.pgdg12+1)
-- Dumped by pg_dump version 17.12 (Ubuntu 17.12-1.pgdg26.04+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: vector; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;


--
-- Name: EXTENSION vector; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION vector IS 'vector data type and ivfflat and hnsw access methods';


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: brokers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.brokers (
    id bigint NOT NULL,
    name text NOT NULL,
    mc_number text,
    dot_number text,
    phone text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT brokers_dot_number_check CHECK ((dot_number ~ '^[0-9]+$'::text)),
    CONSTRAINT brokers_identifier_check CHECK ((num_nonnulls(mc_number, dot_number) >= 1)),
    CONSTRAINT brokers_mc_number_check CHECK ((mc_number ~ '^[0-9]+$'::text)),
    CONSTRAINT brokers_name_check CHECK ((btrim(name) <> ''::text))
);


--
-- Name: brokers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.brokers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.brokers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversations (
    id bigint NOT NULL,
    organization_id bigint NOT NULL,
    user_id bigint NOT NULL,
    title text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone
);


--
-- Name: conversations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.conversations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.conversations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: document_chunks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_chunks (
    document_id bigint NOT NULL,
    chunk_index integer NOT NULL,
    organization_id bigint NOT NULL,
    page_number integer,
    content text NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, content)) STORED,
    embedding public.vector(1536),
    embedding_model text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_chunks_chunk_index_check CHECK ((chunk_index >= 0)),
    CONSTRAINT document_chunks_embedding_model_check CHECK (((embedding IS NULL) = (embedding_model IS NULL))),
    CONSTRAINT document_chunks_page_number_check CHECK ((page_number > 0))
);


--
-- Name: document_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_links (
    id bigint NOT NULL,
    organization_id bigint NOT NULL,
    document_id bigint NOT NULL,
    load_id bigint,
    driver_id bigint,
    truck_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_links_single_target_check CHECK ((num_nonnulls(load_id, driver_id, truck_id) = 1))
);


--
-- Name: document_links_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.document_links ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.document_links_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.documents (
    id bigint NOT NULL,
    organization_id bigint NOT NULL,
    uploaded_by bigint NOT NULL,
    doc_type text NOT NULL,
    title text NOT NULL,
    original_filename text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL,
    storage_key text NOT NULL,
    sha256 text NOT NULL,
    page_count integer,
    status text DEFAULT 'uploaded'::text NOT NULL,
    processing_error text,
    extracted_text text,
    extracted_fields jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    index_status text DEFAULT 'pending'::text NOT NULL,
    CONSTRAINT documents_doc_type_check CHECK ((doc_type = ANY (ARRAY['rate_confirmation'::text, 'bol'::text, 'pod'::text, 'invoice'::text, 'lumper_receipt'::text, 'w9'::text, 'insurance'::text, 'registration'::text, 'cdl'::text, 'other'::text]))),
    CONSTRAINT documents_index_status_check CHECK ((index_status = ANY (ARRAY['pending'::text, 'indexed'::text, 'failed'::text]))),
    CONSTRAINT documents_page_count_check CHECK ((page_count >= 0)),
    CONSTRAINT documents_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT documents_size_bytes_check CHECK ((size_bytes >= 0)),
    CONSTRAINT documents_status_check CHECK ((status = ANY (ARRAY['uploaded'::text, 'processing'::text, 'processed'::text, 'failed'::text])))
);


--
-- Name: documents_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.documents ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.documents_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: drivers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.drivers (
    id bigint NOT NULL,
    organization_id bigint NOT NULL,
    user_id bigint,
    full_name text NOT NULL,
    phone text,
    cdl_number text,
    current_truck_id bigint,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT drivers_full_name_check CHECK ((btrim(full_name) <> ''::text))
);


--
-- Name: drivers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.drivers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.drivers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: load_stops; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.load_stops (
    id bigint NOT NULL,
    load_id bigint NOT NULL,
    stop_order smallint NOT NULL,
    stop_type text NOT NULL,
    facility_name text,
    address text NOT NULL,
    city text NOT NULL,
    state text NOT NULL,
    zip text,
    timezone text,
    window_start timestamp with time zone,
    window_end timestamp with time zone,
    reference text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT load_stops_stop_order_check CHECK ((stop_order > 0)),
    CONSTRAINT load_stops_stop_type_check CHECK ((stop_type = ANY (ARRAY['pickup'::text, 'delivery'::text]))),
    CONSTRAINT load_stops_window_check CHECK ((window_end >= window_start))
);


--
-- Name: load_stops_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.load_stops ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.load_stops_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: loads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.loads (
    id bigint NOT NULL,
    organization_id bigint NOT NULL,
    broker_id bigint,
    broker_contact_name text,
    broker_contact_phone text,
    broker_contact_email text,
    load_number text NOT NULL,
    rate numeric(10,2),
    commodity text,
    weight_lbs integer,
    equipment_type text,
    status text DEFAULT 'booked'::text NOT NULL,
    driver_id bigint,
    truck_id bigint,
    notes text,
    created_by bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    driver_instructions text,
    driver_notes text,
    CONSTRAINT loads_equipment_type_check CHECK ((equipment_type = ANY (ARRAY['dry_van'::text, 'reefer'::text, 'flatbed'::text, 'step_deck'::text, 'power_only'::text, 'box_truck'::text, 'hotshot'::text, 'other'::text]))),
    CONSTRAINT loads_load_number_check CHECK ((btrim(load_number) <> ''::text)),
    CONSTRAINT loads_rate_check CHECK ((rate >= (0)::numeric)),
    CONSTRAINT loads_status_check CHECK ((status = ANY (ARRAY['booked'::text, 'dispatched'::text, 'in_transit'::text, 'delivered'::text, 'invoiced'::text, 'paid'::text, 'cancelled'::text]))),
    CONSTRAINT loads_weight_lbs_check CHECK ((weight_lbs > 0))
);


--
-- Name: loads_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.loads ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.loads_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id bigint NOT NULL,
    conversation_id bigint NOT NULL,
    role text NOT NULL,
    content text NOT NULL,
    sources jsonb,
    trace_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT messages_role_check CHECK ((role = ANY (ARRAY['user'::text, 'assistant'::text, 'system'::text, 'tool'::text])))
);


--
-- Name: messages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.messages ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.messages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: organizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.organizations (
    id bigint NOT NULL,
    name text NOT NULL,
    usdot_number text NOT NULL,
    mc_number text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    join_code text NOT NULL,
    CONSTRAINT organizations_join_code_check CHECK ((join_code ~ '^[A-HJ-NP-Z2-9]{8}$'::text)),
    CONSTRAINT organizations_mc_number_check CHECK ((mc_number ~ '^[0-9]+$'::text)),
    CONSTRAINT organizations_name_check CHECK ((btrim(name) <> ''::text)),
    CONSTRAINT organizations_usdot_number_check CHECK ((usdot_number ~ '^[0-9]+$'::text))
);


--
-- Name: organizations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.organizations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.organizations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: refresh_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refresh_tokens (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: refresh_tokens_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.refresh_tokens ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.refresh_tokens_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    id smallint NOT NULL,
    name text NOT NULL,
    CONSTRAINT roles_name_check CHECK ((name = ANY (ARRAY['dispatcher'::text, 'driver'::text])))
);


--
-- Name: roles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.roles ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.roles_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


--
-- Name: trucks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trucks (
    id bigint NOT NULL,
    organization_id bigint NOT NULL,
    unit_number text NOT NULL,
    vin text,
    plate text,
    equipment_type text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT trucks_equipment_type_check CHECK ((equipment_type = ANY (ARRAY['dry_van'::text, 'reefer'::text, 'flatbed'::text, 'step_deck'::text, 'power_only'::text, 'box_truck'::text, 'hotshot'::text, 'other'::text]))),
    CONSTRAINT trucks_unit_number_check CHECK ((btrim(unit_number) <> ''::text))
);


--
-- Name: trucks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.trucks ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trucks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_roles (
    user_id bigint NOT NULL,
    role_id smallint NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id bigint NOT NULL,
    organization_id bigint NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    full_name text NOT NULL,
    phone text,
    preferred_language text DEFAULT 'en'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    CONSTRAINT users_email_check CHECK (((email = lower(email)) AND (btrim(email) <> ''::text))),
    CONSTRAINT users_full_name_check CHECK ((btrim(full_name) <> ''::text)),
    CONSTRAINT users_preferred_language_check CHECK ((preferred_language ~ '^[a-z]{2,3}(-[A-Z]{2})?$'::text)),
    CONSTRAINT users_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text])))
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.users ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: brokers brokers_dot_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.brokers
    ADD CONSTRAINT brokers_dot_number_key UNIQUE (dot_number);


--
-- Name: brokers brokers_mc_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.brokers
    ADD CONSTRAINT brokers_mc_number_key UNIQUE (mc_number);


--
-- Name: brokers brokers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.brokers
    ADD CONSTRAINT brokers_pkey PRIMARY KEY (id);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (id);


--
-- Name: document_chunks document_chunks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_chunks
    ADD CONSTRAINT document_chunks_pkey PRIMARY KEY (document_id, chunk_index);


--
-- Name: document_links document_links_document_id_load_id_driver_id_truck_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_links
    ADD CONSTRAINT document_links_document_id_load_id_driver_id_truck_id_key UNIQUE NULLS NOT DISTINCT (document_id, load_id, driver_id, truck_id);


--
-- Name: document_links document_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_links
    ADD CONSTRAINT document_links_pkey PRIMARY KEY (id);


--
-- Name: documents documents_organization_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_organization_id_id_key UNIQUE (organization_id, id);


--
-- Name: documents documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_pkey PRIMARY KEY (id);


--
-- Name: documents documents_storage_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_storage_key_key UNIQUE (storage_key);


--
-- Name: drivers drivers_organization_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drivers
    ADD CONSTRAINT drivers_organization_id_id_key UNIQUE (organization_id, id);


--
-- Name: drivers drivers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drivers
    ADD CONSTRAINT drivers_pkey PRIMARY KEY (id);


--
-- Name: drivers drivers_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drivers
    ADD CONSTRAINT drivers_user_id_key UNIQUE (user_id);


--
-- Name: load_stops load_stops_load_id_stop_order_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.load_stops
    ADD CONSTRAINT load_stops_load_id_stop_order_key UNIQUE (load_id, stop_order) DEFERRABLE;


--
-- Name: load_stops load_stops_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.load_stops
    ADD CONSTRAINT load_stops_pkey PRIMARY KEY (id);


--
-- Name: loads loads_organization_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loads
    ADD CONSTRAINT loads_organization_id_id_key UNIQUE (organization_id, id);


--
-- Name: loads loads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loads
    ADD CONSTRAINT loads_pkey PRIMARY KEY (id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: organizations organizations_join_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_join_code_key UNIQUE (join_code);


--
-- Name: organizations organizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_pkey PRIMARY KEY (id);


--
-- Name: organizations organizations_usdot_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_usdot_number_key UNIQUE (usdot_number);


--
-- Name: refresh_tokens refresh_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id);


--
-- Name: refresh_tokens refresh_tokens_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_token_hash_key UNIQUE (token_hash);


--
-- Name: roles roles_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_name_key UNIQUE (name);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: trucks trucks_organization_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trucks
    ADD CONSTRAINT trucks_organization_id_id_key UNIQUE (organization_id, id);


--
-- Name: trucks trucks_organization_id_unit_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trucks
    ADD CONSTRAINT trucks_organization_id_unit_number_key UNIQUE (organization_id, unit_number);


--
-- Name: trucks trucks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trucks
    ADD CONSTRAINT trucks_pkey PRIMARY KEY (id);


--
-- Name: user_roles user_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (user_id, role_id);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_organization_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_organization_id_id_key UNIQUE (organization_id, id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: conversations_organization_id_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX conversations_organization_id_user_id_idx ON public.conversations USING btree (organization_id, user_id);


--
-- Name: document_chunks_embedding_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX document_chunks_embedding_idx ON public.document_chunks USING hnsw (embedding public.vector_cosine_ops);


--
-- Name: document_chunks_tsv_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX document_chunks_tsv_idx ON public.document_chunks USING gin (tsv);


--
-- Name: document_links_driver_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX document_links_driver_id_idx ON public.document_links USING btree (driver_id) WHERE (driver_id IS NOT NULL);


--
-- Name: document_links_load_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX document_links_load_id_idx ON public.document_links USING btree (load_id) WHERE (load_id IS NOT NULL);


--
-- Name: document_links_truck_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX document_links_truck_id_idx ON public.document_links USING btree (truck_id) WHERE (truck_id IS NOT NULL);


--
-- Name: documents_organization_id_sha256_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX documents_organization_id_sha256_idx ON public.documents USING btree (organization_id, sha256);


--
-- Name: documents_organization_id_uploaded_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX documents_organization_id_uploaded_by_idx ON public.documents USING btree (organization_id, uploaded_by);


--
-- Name: drivers_organization_id_current_truck_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX drivers_organization_id_current_truck_id_idx ON public.drivers USING btree (organization_id, current_truck_id);


--
-- Name: loads_broker_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX loads_broker_id_idx ON public.loads USING btree (broker_id);


--
-- Name: loads_organization_id_created_by_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX loads_organization_id_created_by_idx ON public.loads USING btree (organization_id, created_by);


--
-- Name: loads_organization_id_driver_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX loads_organization_id_driver_id_idx ON public.loads USING btree (organization_id, driver_id);


--
-- Name: loads_organization_id_load_number_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX loads_organization_id_load_number_idx ON public.loads USING btree (organization_id, load_number);


--
-- Name: loads_organization_id_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX loads_organization_id_status_idx ON public.loads USING btree (organization_id, status);


--
-- Name: loads_organization_id_truck_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX loads_organization_id_truck_id_idx ON public.loads USING btree (organization_id, truck_id);


--
-- Name: messages_conversation_id_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX messages_conversation_id_id_idx ON public.messages USING btree (conversation_id, id);


--
-- Name: refresh_tokens_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refresh_tokens_user_id_idx ON public.refresh_tokens USING btree (user_id);


--
-- Name: users_organization_id_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_organization_id_pending_idx ON public.users USING btree (organization_id) WHERE (status = 'pending'::text);


--
-- Name: brokers brokers_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER brokers_set_updated_at BEFORE UPDATE ON public.brokers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: conversations conversations_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER conversations_set_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: documents documents_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER documents_set_updated_at BEFORE UPDATE ON public.documents FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: drivers drivers_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER drivers_set_updated_at BEFORE UPDATE ON public.drivers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: load_stops load_stops_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER load_stops_set_updated_at BEFORE UPDATE ON public.load_stops FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: loads loads_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER loads_set_updated_at BEFORE UPDATE ON public.loads FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: organizations organizations_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER organizations_set_updated_at BEFORE UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: trucks trucks_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trucks_set_updated_at BEFORE UPDATE ON public.trucks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: users users_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: conversations conversations_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;


--
-- Name: conversations conversations_organization_id_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_organization_id_user_id_fkey FOREIGN KEY (organization_id, user_id) REFERENCES public.users(organization_id, id) ON DELETE RESTRICT;


--
-- Name: document_chunks document_chunks_organization_id_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_chunks
    ADD CONSTRAINT document_chunks_organization_id_document_id_fkey FOREIGN KEY (organization_id, document_id) REFERENCES public.documents(organization_id, id) ON DELETE CASCADE;


--
-- Name: document_links document_links_organization_id_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_links
    ADD CONSTRAINT document_links_organization_id_document_id_fkey FOREIGN KEY (organization_id, document_id) REFERENCES public.documents(organization_id, id) ON DELETE CASCADE;


--
-- Name: document_links document_links_organization_id_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_links
    ADD CONSTRAINT document_links_organization_id_driver_id_fkey FOREIGN KEY (organization_id, driver_id) REFERENCES public.drivers(organization_id, id) ON DELETE CASCADE;


--
-- Name: document_links document_links_organization_id_load_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_links
    ADD CONSTRAINT document_links_organization_id_load_id_fkey FOREIGN KEY (organization_id, load_id) REFERENCES public.loads(organization_id, id) ON DELETE CASCADE;


--
-- Name: document_links document_links_organization_id_truck_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_links
    ADD CONSTRAINT document_links_organization_id_truck_id_fkey FOREIGN KEY (organization_id, truck_id) REFERENCES public.trucks(organization_id, id) ON DELETE CASCADE;


--
-- Name: documents documents_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;


--
-- Name: documents documents_organization_id_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_organization_id_uploaded_by_fkey FOREIGN KEY (organization_id, uploaded_by) REFERENCES public.users(organization_id, id) ON DELETE RESTRICT;


--
-- Name: drivers drivers_organization_id_current_truck_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drivers
    ADD CONSTRAINT drivers_organization_id_current_truck_id_fkey FOREIGN KEY (organization_id, current_truck_id) REFERENCES public.trucks(organization_id, id) ON DELETE RESTRICT;


--
-- Name: drivers drivers_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drivers
    ADD CONSTRAINT drivers_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;


--
-- Name: drivers drivers_organization_id_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.drivers
    ADD CONSTRAINT drivers_organization_id_user_id_fkey FOREIGN KEY (organization_id, user_id) REFERENCES public.users(organization_id, id) ON DELETE RESTRICT;


--
-- Name: load_stops load_stops_load_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.load_stops
    ADD CONSTRAINT load_stops_load_id_fkey FOREIGN KEY (load_id) REFERENCES public.loads(id) ON DELETE CASCADE;


--
-- Name: loads loads_broker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loads
    ADD CONSTRAINT loads_broker_id_fkey FOREIGN KEY (broker_id) REFERENCES public.brokers(id) ON DELETE RESTRICT;


--
-- Name: loads loads_organization_id_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loads
    ADD CONSTRAINT loads_organization_id_created_by_fkey FOREIGN KEY (organization_id, created_by) REFERENCES public.users(organization_id, id) ON DELETE RESTRICT;


--
-- Name: loads loads_organization_id_driver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loads
    ADD CONSTRAINT loads_organization_id_driver_id_fkey FOREIGN KEY (organization_id, driver_id) REFERENCES public.drivers(organization_id, id) ON DELETE RESTRICT;


--
-- Name: loads loads_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loads
    ADD CONSTRAINT loads_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;


--
-- Name: loads loads_organization_id_truck_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.loads
    ADD CONSTRAINT loads_organization_id_truck_id_fkey FOREIGN KEY (organization_id, truck_id) REFERENCES public.trucks(organization_id, id) ON DELETE RESTRICT;


--
-- Name: messages messages_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id) ON DELETE CASCADE;


--
-- Name: refresh_tokens refresh_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: trucks trucks_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trucks
    ADD CONSTRAINT trucks_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;


--
-- Name: user_roles user_roles_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE RESTRICT;


--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;


--
-- PostgreSQL database dump complete
--

\unrestrict dbmate


--
-- Dbmate schema migrations
--

INSERT INTO public.schema_migrations (version) VALUES
    ('20261128083727'),
    ('20261129065401'),
    ('20261129065402'),
    ('20261129065403'),
    ('20261129065404'),
    ('20261129065405'),
    ('20261129065406'),
    ('20261129115305'),
    ('20261129180000'),
    ('20261130090000'),
    ('20261201090000'),
    ('20261202090000');
