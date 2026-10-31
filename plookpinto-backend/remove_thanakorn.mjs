import pg from "pg";
import dotenv from "dotenv";
dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL;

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

const emailToDelete = "thanakorn@pinto.co.th";

// 1) Find user ID in auth.users
const authUser = await client.query("SELECT id FROM auth.users WHERE email = $1", [emailToDelete]);

if (authUser.rows.length > 0) {
  const uid = authUser.rows[0].id;
  console.log(`Found ${emailToDelete} with UUID: ${uid}`);

  // Delete from auth.identities
  await client.query("DELETE FROM auth.identities WHERE user_id = $1", [uid]);
  console.log("Deleted from auth.identities");

  // Delete from public.users
  await client.query("DELETE FROM public.users WHERE email = $1", [emailToDelete]);
  console.log("Deleted from public.users");

  // Delete from auth.users
  await client.query("DELETE FROM auth.users WHERE id = $1", [uid]);
  console.log("Deleted from auth.users");
} else {
  console.log(`${emailToDelete} not found in auth.users, checking public.users...`);
  await client.query("DELETE FROM public.users WHERE email = $1", [emailToDelete]);
}

// Verify plookpinto@admin.com
const plookpintoAuth = await client.query("SELECT id, email FROM auth.users WHERE email = 'plookpinto@admin.com'");
console.log("Active Super Admin in auth.users:", plookpintoAuth.rows);

const plookpintoPublic = await client.query("SELECT id, email, level, admin_role_id FROM public.users WHERE email = 'plookpinto@admin.com'");
console.log("Active Super Admin in public.users:", plookpintoPublic.rows);

await client.end();
console.log("Done!");
