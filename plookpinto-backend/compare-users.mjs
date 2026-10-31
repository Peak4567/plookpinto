import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

await client.connect();

const normalRes = await client.query("SELECT * FROM auth.users WHERE email = 'tatartatae799@gmail.com';");
const adminRes = await client.query("SELECT * FROM auth.users WHERE email = 'thanakorn@pinto.co.th';");

const normal = normalRes.rows[0];
const admin = adminRes.rows[0];

console.log('--- Missing or Diff Columns ---');
for (const key of Object.keys(normal)) {
  if (normal[key] !== admin[key] && !['id', 'email', 'created_at', 'updated_at', 'encrypted_password'].includes(key)) {
    console.log(`${key}:`);
    console.log(`  normal:`, normal[key]);
    console.log(`  admin: `, admin[key]);
  }
}

// Also check auth.identities
const identities = await client.query("SELECT * FROM auth.identities;");
console.log('--- auth.identities count ---', identities.rows.length);
console.log('auth.identities for normal:', identities.rows.filter(r => r.user_id === normal.id));
console.log('auth.identities for admin:', identities.rows.filter(r => r.user_id === admin.id));

await client.end();
