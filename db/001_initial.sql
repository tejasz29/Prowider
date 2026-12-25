CREATE TABLE services (
  id smallint PRIMARY KEY,
  name text NOT NULL UNIQUE
);

CREATE TABLE providers (
  id smallint PRIMARY KEY,
  name text NOT NULL UNIQUE,
  email text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  monthly_quota smallint NOT NULL DEFAULT 10 CHECK (monthly_quota = 10),
  subscription_active boolean NOT NULL DEFAULT false
);

CREATE TABLE provider_services (
  service_id smallint REFERENCES services,
  provider_id smallint REFERENCES providers,
  mandatory boolean NOT NULL,
  PRIMARY KEY (service_id, provider_id)
);

CREATE TABLE allocation_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id)
);

CREATE TABLE rotation (
  service_id smallint PRIMARY KEY REFERENCES services,
  last_provider_id smallint REFERENCES providers
);

CREATE TABLE enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name text NOT NULL,
  mobile text NOT NULL CHECK (mobile ~ '^[0-9]{7,15}$'),
  city text NOT NULL,
  service_id smallint REFERENCES services,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'allocated')),
  pending_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (mobile, service_id)
);

CREATE INDEX pending_enquiries ON enquiries (created_at, id) WHERE status = 'pending';

CREATE TABLE monthly_usage (
  provider_id smallint REFERENCES providers,
  month date,
  received smallint NOT NULL DEFAULT 0 CHECK (received BETWEEN 0 AND 10),
  balance smallint NOT NULL DEFAULT 10 CHECK (balance BETWEEN 0 AND 10),
  PRIMARY KEY (provider_id, month)
);

CREATE TABLE assignments (
  enquiry_id uuid REFERENCES enquiries,
  provider_id smallint REFERENCES providers,
  received_at timestamptz NOT NULL,
  PRIMARY KEY (enquiry_id, provider_id)
);

CREATE INDEX assignments_by_provider ON assignments (provider_id, received_at DESC);

CREATE TABLE notifications (
  enquiry_id uuid,
  provider_id smallint,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'failed', 'sent')),
  simulate_failure boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (enquiry_id, provider_id),
  FOREIGN KEY (enquiry_id, provider_id) REFERENCES assignments
);

CREATE INDEX outstanding_notifications ON notifications (updated_at) WHERE status <> 'sent';

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id smallint NOT NULL REFERENCES providers,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE payment_events (
  id uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payments,
  outcome text NOT NULL CHECK (outcome IN ('succeeded', 'failed')),
  disposition text NOT NULL CHECK (disposition IN ('applied', 'payment_already_final')),
  received_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO services VALUES (1, 'Service 1'), (2, 'Service 2'), (3, 'Service 3');
INSERT INTO providers (id, name, email)
SELECT id, 'Provider ' || id, 'provider' || id || '@example.test' FROM generate_series(1, 8) id;

INSERT INTO provider_services
SELECT service_id, provider_id,
  CASE service_id WHEN 1 THEN provider_id = 1 WHEN 2 THEN provider_id = 5
    ELSE provider_id IN (1, 4) END
FROM services CROSS JOIN generate_series(1, 8) provider_id CROSS JOIN LATERAL (SELECT services.id AS service_id) s
WHERE service_id = 3 OR (service_id = 1 AND provider_id <= 4) OR (service_id = 2 AND provider_id >= 5);

INSERT INTO rotation (service_id) SELECT id FROM services;
INSERT INTO allocation_state DEFAULT VALUES;
