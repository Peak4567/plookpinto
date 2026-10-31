import pg from "pg";
import dotenv from "dotenv";
dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL;
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL in environment");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
console.log("Connected to PostgreSQL database");

const email = "plookpinto@admin.com";
const password = "admin123";
const username = "plookpinto_admin";
const firstName = "Admin";
const lastName = "ปลูกปิ่นโต";

// 1) Check if user already exists
const existingUserRes = await client.query(
  "SELECT id FROM auth.users WHERE email = $1",
  [email]
);

let userId;
if (existingUserRes.rows.length > 0) {
  userId = existingUserRes.rows[0].id;
  console.log(`User already exists with ID: ${userId}, updating password & metadata...`);
  await client.query(
    `
    UPDATE auth.users
    SET 
      encrypted_password = crypt($2, gen_salt('bf')),
      email_confirmed_at = now(),
      is_super_admin = false,
      raw_user_meta_data = jsonb_build_object('username', $3::text, 'first_name', $4::text, 'last_name', $5::text),
      updated_at = now()
    WHERE id = $1
    `,
    [userId, password, username, firstName, lastName]
  );
} else {
  const insertUserRes = await client.query(
    `
    INSERT INTO auth.users (
      id, instance_id, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud,
      is_super_admin, confirmation_token, recovery_token, email_change_token_new, email_change
    ) VALUES (
      gen_random_uuid(),
      '00000000-0000-0000-0000-000000000000',
      $1,
      crypt($2, gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}',
      jsonb_build_object('username', $3::text, 'first_name', $4::text, 'last_name', $5::text),
      now(),
      now(),
      'authenticated',
      'authenticated',
      false, '', '', '', ''
    )
    RETURNING id
    `,
    [email, password, username, firstName, lastName]
  );
  userId = insertUserRes.rows[0].id;
  console.log(`Created new auth.user with ID: ${userId}`);
}

// 2) Handle auth.identities
await client.query("DELETE FROM auth.identities WHERE user_id = $1::uuid", [userId]);
await client.query(
  `
  INSERT INTO auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(),
    $1::uuid,
    jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
    'email',
    $1::text,
    now(),
    now(),
    now()
  )
  `,
  [userId, email]
);
console.log("Updated auth.identities successfully");

// 3) Update public.users role and admin_role_id
await client.query(
  `
  UPDATE public.users
  SET 
    level = 'admin',
    admin_role_id = 'super_admin',
    status = 'active',
    first_name = $2,
    last_name = $3
  WHERE email = $1
  `,
  [email, firstName, lastName]
);
console.log("Updated public.users role to super_admin");

await client.end();

// 4) Test sign in via HTTP to Supabase Auth API
console.log("Testing signInWithPassword with Supabase Auth HTTP API...");
const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: {
    "apikey": SUPABASE_ANON_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    email,
    password,
  }),
});

const body = await res.json();
if (!res.ok) {
  console.error("Sign-in FAILED:", body);
  process.exit(1);
} else {
  console.log("Sign-in SUCCESS!");
  console.log("Access Token received for:", body.user?.email);
  console.log("User ID:", body.user?.id);
}
