--
-- PostgreSQL database dump
--


-- Dumped from database version 18.4
-- Dumped by pg_dump version 18.3

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
-- HARNESS NOTE: the original pg_dump line here was
--   SELECT pg_catalog.set_config('search_path', '', false);
-- with is_local=false, i.e. it is NOT transaction-scoped and would persist
-- for the rest of this long-lived PGlite session (unlike a normal psql
-- restore, which disconnects right after). That silently broke unqualified
-- references (gin_trgm_ops, gen_random_uuid(), etc.) in every migration
-- file run afterwards. Pin it back to the normal default explicitly.
SELECT pg_catalog.set_config('search_path', 'public', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
-- HARNESS NOTE: likewise, pg_dump's "SET row_security = off;" below is not
-- transaction-scoped and would otherwise disable RLS enforcement for the
-- rest of this long-lived PGlite session for every non-exempt role,
-- silently invalidating every RLS smoke test run afterwards. Pin back on.
SET row_security = on;

--
-- Name: shop_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.shop_status AS ENUM (
    'pending',
    'approved',
    'rejected'
);


--
-- Name: ticket_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.ticket_status AS ENUM (
    'open',
    'in_progress',
    'resolved'
);


--
-- Name: user_level; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.user_level AS ENUM (
    'user',
    'admin'
);


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conversations (
    id integer NOT NULL,
    user_id integer NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: conversations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.conversations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: conversations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.conversations_id_seq OWNED BY public.conversations.id;


--
-- Name: home_banners; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.home_banners (
    id integer NOT NULL,
    image_url character varying(255) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_active boolean DEFAULT true NOT NULL
);


--
-- Name: home_banners_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.home_banners_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: home_banners_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.home_banners_id_seq OWNED BY public.home_banners.id;


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id integer NOT NULL,
    conversation_id integer NOT NULL,
    sender_type character varying(10) NOT NULL,
    message text NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT messages_sender_type_check CHECK (((sender_type)::text = ANY ((ARRAY['user'::character varying, 'admin'::character varying])::text[])))
);


--
-- Name: messages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.messages_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: messages_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.messages_id_seq OWNED BY public.messages.id;


--
-- Name: order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_items (
    id integer NOT NULL,
    order_id integer NOT NULL,
    product_id integer,
    product_name character varying(255) NOT NULL,
    image_url text,
    price numeric(10,2) NOT NULL,
    qty integer NOT NULL,
    subtotal numeric(10,2) NOT NULL
);


--
-- Name: order_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.order_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: order_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.order_items_id_seq OWNED BY public.order_items.id;


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id integer NOT NULL,
    order_no character varying(20) NOT NULL,
    user_id integer NOT NULL,
    subtotal numeric(10,2) NOT NULL,
    discount_amount numeric(10,2) DEFAULT 0 NOT NULL,
    promo_code character varying(30),
    total_amount numeric(10,2) NOT NULL,
    status character varying(20) DEFAULT 'paid'::character varying NOT NULL,
    shipping_address text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT orders_status_check CHECK (((status)::text = ANY ((ARRAY['paid'::character varying, 'shipped'::character varying, 'completed'::character varying, 'cancelled'::character varying])::text[])))
);


--
-- Name: orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.orders_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: orders_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.orders_id_seq OWNED BY public.orders.id;


--
-- Name: popular_products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.popular_products (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    shop_name character varying(255) NOT NULL,
    price integer NOT NULL,
    image_url text NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: popular_products_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.popular_products_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: popular_products_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.popular_products_id_seq OWNED BY public.popular_products.id;


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id integer NOT NULL,
    name character varying(255) NOT NULL,
    price numeric(10,2) NOT NULL,
    stock integer NOT NULL,
    status character varying(50) DEFAULT 'รออนุมัติ'::character varying,
    added_by character varying(255) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    image_url character varying(255),
    sold integer DEFAULT 0,
    is_promoted boolean DEFAULT false NOT NULL
);


--
-- Name: products_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.products_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: products_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.products_id_seq OWNED BY public.products.id;


--
-- Name: promo_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promo_codes (
    id integer NOT NULL,
    code character varying(30) NOT NULL,
    title character varying(150) NOT NULL,
    discount_type character varying(10) NOT NULL,
    discount_value numeric(10,2) NOT NULL,
    min_order_amount numeric(10,2) DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT promo_codes_discount_type_check CHECK (((discount_type)::text = ANY ((ARRAY['percent'::character varying, 'fixed'::character varying])::text[])))
);


--
-- Name: promo_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.promo_codes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: promo_codes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.promo_codes_id_seq OWNED BY public.promo_codes.id;


--
-- Name: shops; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shops (
    id integer NOT NULL,
    user_id integer NOT NULL,
    shop_name character varying(150) NOT NULL,
    category character varying(100),
    description text,
    id_card_url text,
    farmer_registration_url text,
    status public.shop_status DEFAULT 'pending'::public.shop_status NOT NULL,
    reason text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: shops_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.shops_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: shops_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.shops_id_seq OWNED BY public.shops.id;


--
-- Name: system_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_settings (
    id integer NOT NULL,
    app_logo_url character varying(255) DEFAULT NULL::character varying,
    is_maintenance_mode boolean DEFAULT false,
    allow_new_registrations boolean DEFAULT true,
    system_version character varying(50) DEFAULT '1.0.4'::character varying,
    api_timeout integer DEFAULT 5000,
    max_upload_size integer DEFAULT 5,
    require_shop_verification boolean DEFAULT true,
    auto_approve_products boolean DEFAULT false,
    allow_customer_reviews boolean DEFAULT true,
    enable_cod boolean DEFAULT true,
    market_commission_rate numeric(5,2) DEFAULT 2.50,
    min_withdraw_amount numeric(10,2) DEFAULT 100.00,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: system_settings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.system_settings_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: system_settings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.system_settings_id_seq OWNED BY public.system_settings.id;


--
-- Name: tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tickets (
    id integer NOT NULL,
    ticket_no character varying(20) NOT NULL,
    user_id integer NOT NULL,
    type character varying(20) DEFAULT 'other'::character varying NOT NULL,
    subject character varying(255) NOT NULL,
    message text NOT NULL,
    status public.ticket_status DEFAULT 'open'::public.ticket_status NOT NULL,
    admin_note text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: tickets_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.tickets_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: tickets_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.tickets_id_seq OWNED BY public.tickets.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username character varying(50) NOT NULL,
    password_hash character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    level public.user_level DEFAULT 'user'::public.user_level NOT NULL,
    first_name character varying(100),
    last_name character varying(100),
    address text,
    email character varying(255),
    phone character varying(20),
    avatar_url text,
    sub_district character varying(100),
    district character varying(100),
    province character varying(100),
    house_number character varying(50),
    village character varying(100),
    soi character varying(100),
    road character varying(100),
    postal_code character varying(10),
    wallet_balance numeric(10,2) DEFAULT 0 NOT NULL
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: wallet_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wallet_transactions (
    id integer NOT NULL,
    user_id integer NOT NULL,
    amount numeric(10,2) NOT NULL,
    type character varying(10) NOT NULL,
    reason character varying(255) NOT NULL,
    created_by character varying(100) DEFAULT 'system'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT wallet_transactions_type_check CHECK (((type)::text = ANY ((ARRAY['credit'::character varying, 'debit'::character varying])::text[])))
);


--
-- Name: wallet_transactions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.wallet_transactions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: wallet_transactions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.wallet_transactions_id_seq OWNED BY public.wallet_transactions.id;


--
-- Name: conversations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations ALTER COLUMN id SET DEFAULT nextval('public.conversations_id_seq'::regclass);


--
-- Name: home_banners id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_banners ALTER COLUMN id SET DEFAULT nextval('public.home_banners_id_seq'::regclass);


--
-- Name: messages id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages ALTER COLUMN id SET DEFAULT nextval('public.messages_id_seq'::regclass);


--
-- Name: order_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items ALTER COLUMN id SET DEFAULT nextval('public.order_items_id_seq'::regclass);


--
-- Name: orders id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders ALTER COLUMN id SET DEFAULT nextval('public.orders_id_seq'::regclass);


--
-- Name: popular_products id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.popular_products ALTER COLUMN id SET DEFAULT nextval('public.popular_products_id_seq'::regclass);


--
-- Name: products id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products ALTER COLUMN id SET DEFAULT nextval('public.products_id_seq'::regclass);


--
-- Name: promo_codes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promo_codes ALTER COLUMN id SET DEFAULT nextval('public.promo_codes_id_seq'::regclass);


--
-- Name: shops id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shops ALTER COLUMN id SET DEFAULT nextval('public.shops_id_seq'::regclass);


--
-- Name: system_settings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_settings ALTER COLUMN id SET DEFAULT nextval('public.system_settings_id_seq'::regclass);


--
-- Name: tickets id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tickets ALTER COLUMN id SET DEFAULT nextval('public.tickets_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: wallet_transactions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions ALTER COLUMN id SET DEFAULT nextval('public.wallet_transactions_id_seq'::regclass);


--
-- Data for Name: conversations; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.conversations (id, user_id, updated_at, created_at) VALUES (1, 1, '2026-07-25 20:43:46.418867+07', '2026-07-25 14:30:29.481825+07');


--
-- Data for Name: home_banners; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.home_banners (id, image_url, created_at, is_active) VALUES (4, 'http://10.0.2.2:8001/uploads/1782485979951.jpeg', '2026-06-26 21:59:39.956323', true);
INSERT INTO public.home_banners (id, image_url, created_at, is_active) VALUES (5, 'http://10.0.2.2:8001/uploads/1782565755620.jpeg', '2026-06-27 20:09:15.660267', true);
INSERT INTO public.home_banners (id, image_url, created_at, is_active) VALUES (3, 'http://10.0.2.2:8001/uploads/1782485603522.jpeg', '2026-06-26 21:53:23.529756', true);


--
-- Data for Name: messages; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.messages (id, conversation_id, sender_type, message, is_read, created_at) VALUES (1, 1, 'user', 'สวัสดีครับ อยากสอบถามเรื่องสินค้า', true, '2026-07-25 14:30:29.483713+07');
INSERT INTO public.messages (id, conversation_id, sender_type, message, is_read, created_at) VALUES (2, 1, 'admin', 'สวัสดีครับ ยินดีให้บริการครับ มีอะไรให้ช่วยเหลือไหมครับ', true, '2026-07-25 14:30:44.967268+07');
INSERT INTO public.messages (id, conversation_id, sender_type, message, is_read, created_at) VALUES (3, 1, 'user', 'dsfsf', true, '2026-07-25 20:43:46.405769+07');


--
-- Data for Name: order_items; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (1, 1, NULL, 'Home', NULL, 800.00, 1, 800.00);
INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (2, 2, NULL, 'Cat', NULL, 80.00, 1, 80.00);
INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (8, 4, 5, 'ผักคะน้าออร์แกนิก มัดละ 300 กรัม', 'https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?w=400&q=80', 45.00, 1, 45.00);
INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (9, 4, 6, 'แอปเปิ้ลแดงนำเข้า แพ็ค 1 กก.', 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?w=400&q=80', 89.00, 1, 89.00);
INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (10, 5, 8, 'ใบกะเพราสด ห่อ 100 กรัม', 'https://images.unsplash.com/photo-1618375569909-3c8616cf7733?w=400&q=80', 25.00, 2, 50.00);
INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (11, 6, 5, 'ผักคะน้าออร์แกนิก มัดละ 300 กรัม', 'https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?w=400&q=80', 45.00, 1, 45.00);
INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (12, 7, 8, 'ใบกะเพราสด ห่อ 100 กรัม', 'https://images.unsplash.com/photo-1618375569909-3c8616cf7733?w=400&q=80', 25.00, 1, 25.00);
INSERT INTO public.order_items (id, order_id, product_id, product_name, image_url, price, qty, subtotal) VALUES (13, 8, 8, 'ใบกะเพราสด ห่อ 100 กรัม', 'https://images.unsplash.com/photo-1618375569909-3c8616cf7733?w=400&q=80', 25.00, 1, 25.00);


--
-- Data for Name: orders; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.orders (id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status, shipping_address, created_at) VALUES (1, 'ORD-00001', 1, 800.00, 120.00, 'ORGANIC15', 680.00, 'shipped', '96/42 กรุงเทพฯ', '2026-07-25 14:25:15.057834+07');
INSERT INTO public.orders (id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status, shipping_address, created_at) VALUES (4, 'ORD-00003', 1, 134.00, 0.00, NULL, 134.00, 'paid', NULL, '2026-08-08 17:54:55.771062+07');
INSERT INTO public.orders (id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status, shipping_address, created_at) VALUES (5, 'ORD-00004', 1, 50.00, 0.00, NULL, 50.00, 'paid', NULL, '2026-08-08 17:55:38.779142+07');
INSERT INTO public.orders (id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status, shipping_address, created_at) VALUES (2, 'ORD-00002', 1, 80.00, 40.00, 'FREESHIP40', 40.00, 'shipped', NULL, '2026-07-25 14:45:07.375029+07');
INSERT INTO public.orders (id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status, shipping_address, created_at) VALUES (6, 'ORD-00005', 1, 45.00, 0.00, NULL, 45.00, 'shipped', NULL, '2026-08-08 18:10:11.775491+07');
INSERT INTO public.orders (id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status, shipping_address, created_at) VALUES (7, 'ORD-00006', 1, 25.00, 0.00, NULL, 25.00, 'shipped', NULL, '2026-08-16 14:54:24.177218+07');
INSERT INTO public.orders (id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status, shipping_address, created_at) VALUES (8, 'ORD-00007', 1, 25.00, 0.00, NULL, 25.00, 'shipped', NULL, '2026-08-16 20:28:11.020262+07');


--
-- Data for Name: popular_products; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (1, 'เมล็ดพันธุ์แอปเปิ้ลฟูจิ', 'สวนผู้ใหญ่พีค', 120, 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?w=200&q=80', '2026-06-09 21:12:10.009652');
INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (2, 'กล้วยหอมทองแพ็คคู่', 'กล้วยทอดคุณพ่อนาย', 65, 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=200&q=80', '2026-06-09 21:12:10.009652');
INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (3, 'มะละกอฮอลแลนด์สุก', 'ไร่รุ่งเรืองวิทย์', 89, 'https://images.unsplash.com/photo-1526318896980-cf78c088247c?w=200&q=80', '2026-06-09 21:12:10.009652');
INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (4, 'ส้มสายน้ำผึ้งคัดเกรด', 'ส้มหวานปรีดา', 150, 'https://images.unsplash.com/photo-1547514701-42782101795e?w=200&q=80', '2026-06-09 21:12:10.009652');
INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (5, 'เมล็ดพันธุ์แอปเปิ้ลฟูจิ', 'สวนผู้ใหญ่พีค', 120, 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?w=200&q=80', '2026-06-09 21:13:36.943146');
INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (6, 'กล้วยหอมทองแพ็คคู่', 'กล้วยทอดคุณพ่อนาย', 65, 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?w=200&q=80', '2026-06-09 21:13:36.943146');
INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (7, 'มะละกอฮอลแลนด์สุก', 'ไร่รุ่งเรืองวิทย์', 89, 'https://images.unsplash.com/photo-1526318896980-cf78c088247c?w=200&q=80', '2026-06-09 21:13:36.943146');
INSERT INTO public.popular_products (id, name, shop_name, price, image_url, created_at) VALUES (8, 'ส้มสายน้ำผึ้งคัดเกรด', 'ส้มหวานปรีดา', 150, 'https://images.unsplash.com/photo-1547514701-42782101795e?w=200&q=80', '2026-06-09 21:13:36.943146');


--
-- Data for Name: products; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.products (id, name, price, stock, status, added_by, created_at, image_url, sold, is_promoted) VALUES (7, 'ข้าวหอมมะลิแท้ ถุง 5 กก.', 220.00, 20, 'อนุมัติ', 'Peak', '2026-08-08 17:23:31.689686', 'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400&q=80', 0, false);
INSERT INTO public.products (id, name, price, stock, status, added_by, created_at, image_url, sold, is_promoted) VALUES (9, 'ไข่ไก่ออร์แกนิก แผง 30 ฟอง', 120.00, 20, 'อนุมัติ', 'Peak', '2026-08-08 17:23:31.689686', 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400&q=80', 0, false);
INSERT INTO public.products (id, name, price, stock, status, added_by, created_at, image_url, sold, is_promoted) VALUES (6, 'แอปเปิ้ลแดงนำเข้า แพ็ค 1 กก.', 89.00, 19, 'อนุมัติ', 'Peak', '2026-08-08 17:23:31.689686', 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?w=400&q=80', 1, false);
INSERT INTO public.products (id, name, price, stock, status, added_by, created_at, image_url, sold, is_promoted) VALUES (5, 'ผักคะน้าออร์แกนิก มัดละ 300 กรัม', 45.00, 18, 'อนุมัติ', 'Peak', '2026-08-08 17:23:31.689686', 'https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?w=400&q=80', 2, false);
INSERT INTO public.products (id, name, price, stock, status, added_by, created_at, image_url, sold, is_promoted) VALUES (8, 'ใบกะเพราสด ห่อ 100 กรัม', 25.00, 16, 'อนุมัติ', 'Peak', '2026-08-08 17:23:31.689686', 'https://images.unsplash.com/photo-1618375569909-3c8616cf7733?w=400&q=80', 4, false);


--
-- Data for Name: promo_codes; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.promo_codes (id, code, title, discount_type, discount_value, min_order_amount, is_active, expires_at, created_at) VALUES (1, 'ORGANIC15', 'ลด 15% ผักออร์แกนิกทั้งร้าน', 'percent', 15.00, 200.00, true, NULL, '2026-07-25 14:19:45.443197+07');
INSERT INTO public.promo_codes (id, code, title, discount_type, discount_value, min_order_amount, is_active, expires_at, created_at) VALUES (2, 'FREESHIP40', 'ส่วนลดค่าส่ง', 'fixed', 40.00, 0.00, true, NULL, '2026-07-25 14:19:45.453254+07');


--
-- Data for Name: shops; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.shops (id, user_id, shop_name, category, description, id_card_url, farmer_registration_url, status, reason, created_at) VALUES (2, 1, 'สวนผักอินทรีย์ของพีค', 'ผัก', 'ร้านขายผักออร์แกนิกปลอดสารพิษ ปลูกเองสดใหม่ทุกวัน', NULL, NULL, 'approved', NULL, '2026-07-25 12:21:40.379183+07');


--
-- Data for Name: system_settings; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.system_settings (id, app_logo_url, is_maintenance_mode, allow_new_registrations, system_version, api_timeout, max_upload_size, require_shop_verification, auto_approve_products, allow_customer_reviews, enable_cod, market_commission_rate, min_withdraw_amount, updated_at) VALUES (1, NULL, false, true, '1.0.5', 5000, 5, false, false, true, true, 2.50, 100.00, '2026-06-26 21:38:36.831373');


--
-- Data for Name: tickets; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.tickets (id, ticket_no, user_id, type, subject, message, status, admin_note, created_at) VALUES (2, 'TK-0001', 1, 'other', 'TestReportUI', 'Ai', 'open', NULL, '2026-07-25 13:58:57.267781+07');
INSERT INTO public.tickets (id, ticket_no, user_id, type, subject, message, status, admin_note, created_at) VALUES (3, 'TK-0002', 1, 'other', 'TestReportUI', 'Ai', 'open', NULL, '2026-07-25 13:59:00.58393+07');


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.users (id, username, password_hash, created_at, level, first_name, last_name, address, email, phone, avatar_url, sub_district, district, province, house_number, village, soi, road, postal_code, wallet_balance) VALUES (1, 'Peak', '$2b$10$In.zEqNtZmwgviDdS4WUjOlBvBgPQEzPXKNGxBBCQ16KsdoVhIYiO', '2026-05-30 11:02:56.399381+07', 'admin', 'Sarunyakorn', 'Thepsuntorn', '96/42', 'peak@example.com', '0812345678', 'http://10.0.2.2:8001/uploads/1784950667777.jpeg', 'ลาดพร้าว', 'ลาดพร้าว', 'กรุงเทพมหานคร', '96/42', 'หมู่ 5', 'สุขใจ', 'เกษตร-นวมินทร์', '10230', 721.00);
INSERT INTO public.users (id, username, password_hash, created_at, level, first_name, last_name, address, email, phone, avatar_url, sub_district, district, province, house_number, village, soi, road, postal_code, wallet_balance) VALUES (2, 'Peak4567', '$2b$10$RiY15QQ83yuSCEEIxTNjD.JYAtwaniMsxYdAbt27YDb7kF1X2blnK', '2026-07-25 10:32:23.142791+07', 'user', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0.00);


--
-- Data for Name: wallet_transactions; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (1, 1, 500.00, 'credit', 'เติมเงินทดสอบ', 'admin', '2026-07-25 14:15:47.852826+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (2, 1, 100.00, 'debit', 'ทดสอบหักเงิน', 'admin', '2026-07-25 14:16:01.044433+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (3, 1, 1000.00, 'credit', 'เติมเงินทดสอบสั่งซื้อ', 'admin', '2026-07-25 14:25:15.04291+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (4, 1, 680.00, 'debit', 'ชำระค่าสินค้า (1 รายการ)', 'system', '2026-07-25 14:25:15.057834+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (5, 1, 40.00, 'debit', 'ชำระค่าสินค้า (1 รายการ)', 'system', '2026-07-25 14:45:07.375029+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (6, 1, 50.00, 'credit', 'เติมเงินผ่าน พร้อมเพย์ (โหมดสาธิต)', 'user-topup', '2026-08-08 17:24:23.032804+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (7, 1, 300.00, 'credit', 'เติมเงินผ่าน พร้อมเพย์ (โหมดสาธิต)', 'user-topup', '2026-08-08 17:43:07.72414+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (9, 1, 134.00, 'debit', 'ชำระค่าสินค้า (2 รายการ)', 'system', '2026-08-08 17:54:55.771062+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (10, 1, 50.00, 'debit', 'ชำระค่าสินค้า (1 รายการ)', 'system', '2026-08-08 17:55:38.779142+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (11, 1, 45.00, 'debit', 'ชำระค่าสินค้า (1 รายการ)', 'system', '2026-08-08 18:10:11.775491+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (12, 1, 25.00, 'debit', 'ชำระค่าสินค้า (1 รายการ)', 'system', '2026-08-16 14:54:24.177218+07');
INSERT INTO public.wallet_transactions (id, user_id, amount, type, reason, created_by, created_at) VALUES (13, 1, 25.00, 'debit', 'ชำระค่าสินค้า (1 รายการ)', 'system', '2026-08-16 20:28:11.020262+07');


--
-- Name: conversations_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.conversations_id_seq', 1, true);


--
-- Name: home_banners_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.home_banners_id_seq', 5, true);


--
-- Name: messages_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.messages_id_seq', 3, true);


--
-- Name: order_items_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.order_items_id_seq', 13, true);


--
-- Name: orders_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.orders_id_seq', 8, true);


--
-- Name: popular_products_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.popular_products_id_seq', 8, true);


--
-- Name: products_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.products_id_seq', 9, true);


--
-- Name: promo_codes_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.promo_codes_id_seq', 2, true);


--
-- Name: shops_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.shops_id_seq', 2, true);


--
-- Name: system_settings_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.system_settings_id_seq', 1, false);


--
-- Name: tickets_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.tickets_id_seq', 3, true);


--
-- Name: users_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.users_id_seq', 4, true);


--
-- Name: wallet_transactions_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.wallet_transactions_id_seq', 13, true);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (id);


--
-- Name: conversations conversations_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_user_id_key UNIQUE (user_id);


--
-- Name: home_banners home_banners_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.home_banners
    ADD CONSTRAINT home_banners_pkey PRIMARY KEY (id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);


--
-- Name: orders orders_order_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_order_no_key UNIQUE (order_no);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: popular_products popular_products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.popular_products
    ADD CONSTRAINT popular_products_pkey PRIMARY KEY (id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: promo_codes promo_codes_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promo_codes
    ADD CONSTRAINT promo_codes_code_key UNIQUE (code);


--
-- Name: promo_codes promo_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promo_codes
    ADD CONSTRAINT promo_codes_pkey PRIMARY KEY (id);


--
-- Name: shops shops_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shops
    ADD CONSTRAINT shops_pkey PRIMARY KEY (id);


--
-- Name: shops shops_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shops
    ADD CONSTRAINT shops_user_id_key UNIQUE (user_id);


--
-- Name: system_settings system_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_settings
    ADD CONSTRAINT system_settings_pkey PRIMARY KEY (id);


--
-- Name: tickets tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_pkey PRIMARY KEY (id);


--
-- Name: tickets tickets_ticket_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_ticket_no_key UNIQUE (ticket_no);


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
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: wallet_transactions wallet_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_pkey PRIMARY KEY (id);


--
-- Name: conversations conversations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conversations
    ADD CONSTRAINT conversations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: messages messages_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.conversations(id) ON DELETE CASCADE;


--
-- Name: order_items order_items_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: order_items order_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;


--
-- Name: orders orders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: shops shops_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shops
    ADD CONSTRAINT shops_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: tickets tickets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: wallet_transactions wallet_transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


