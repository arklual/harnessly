-- Whose consent the machine's current keys carry (docs/hub/machine.md, "Whose keys", HRN-1785): the person whose code
-- registered them last. A person's own data is given to a machine only while that is its owner. NULL means whoever
-- connected the machine (connected_by, else created_by); "-" means nobody known. Additive only.

ALTER TABLE machines ADD COLUMN keys_by TEXT;
