import Gio from 'gi://Gio';
import Secret from 'gi://Secret';

const SCHEMA_ID = 'org.gnome.shell.extensions.ai-limits';
const ATTRS = {provider: 'opencode-go'};
let promisified = false;

function ensure() {
    if (promisified)
        return;
    Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');
    Gio._promisify(Secret, 'password_store', 'password_store_finish');
    Gio._promisify(Secret, 'password_clear', 'password_clear_finish');
    promisified = true;
}

function schema() {
    return Secret.Schema.new(SCHEMA_ID, Secret.SchemaFlags.NONE, {
        provider: Secret.SchemaAttributeType.STRING,
    });
}

export async function lookupKey(cancellable = null) {
    ensure();
    const key = await Secret.password_lookup(schema(), ATTRS, cancellable);
    return key || null;
}

export async function storeKey(key, cancellable = null) {
    ensure();
    if (!key) {
        await Secret.password_clear(schema(), ATTRS, cancellable);
        return;
    }
    await Secret.password_store(schema(), ATTRS, Secret.COLLECTION_DEFAULT,
        'OpenCode Go API anahtarı', key, cancellable);
}
