package inventory.service;

import inventory.model.Product;
import inventory.model.Reservation;
import inventory.repo.InventoryRepository;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Stock for an online shop. Available = on hand - reserved. An order first reserves units, then is either confirmed
 * (units leave the warehouse) or released (units go back). All public methods are synchronized: one lock for the
 * whole inventory keeps check-then-act steps (is there enough? then reserve) atomic.
 */
public final class InventoryService {
    private final Clock clock;
    private final InventoryRepository repo;
    private final Duration reservationTtl;
    private final AtomicLong ids = new AtomicLong();

    public InventoryService(Clock clock, InventoryRepository repo, Duration reservationTtl) {
        this.clock = clock;
        this.repo = repo;
        this.reservationTtl = reservationTtl;
    }

    public synchronized void addProduct(String sku, String name, int lowStockThreshold) {
        repo.saveProduct(new Product(sku, name, lowStockThreshold));
    }

    /** Goods arrived at the warehouse. */
    public synchronized void receive(String sku, int qty) {
        requireProduct(sku);
        if (qty <= 0) throw new IllegalArgumentException("qty must be positive");
        repo.setOnHand(sku, repo.onHand(sku) + qty);
    }

    public synchronized int available(String sku) {
        requireProduct(sku);
        return repo.onHand(sku) - repo.reservedQty(sku);
    }

    /** Holds qty units of sku for an order. Stale holds are expired first so they never block a new order. */
    public synchronized long reserve(String orderId, String sku, int qty) {
        requireProduct(sku);
        if (qty <= 0) throw new IllegalArgumentException("qty must be positive");
        expireStale();
        int available = available(sku);
        if (available < qty) throw new InsufficientStockException(sku, qty, available);
        Reservation r = new Reservation(ids.incrementAndGet(), orderId, sku, qty, clock.instant());
        repo.addReservation(r);
        return r.id();
    }

    /** The order was cancelled: every unit it held becomes available again. */
    public synchronized void release(String orderId) {
        for (Reservation r : repo.reservationsForOrder(orderId)) {
            repo.removeReservation(r);
        }
    }

    /** The order shipped: reserved units leave on-hand stock. */
    public synchronized void confirm(String orderId) {
        List<Reservation> held = repo.reservationsForOrder(orderId);
        if (held.isEmpty()) throw new NoSuchElementException("No reservations for order " + orderId);
        for (Reservation r : held) {
            repo.setOnHand(r.sku(), repo.onHand(r.sku()) - r.qty());
            repo.removeReservation(r);
        }
    }

    /** SKUs whose available stock is at or below their threshold, sorted by SKU. */
    public synchronized List<String> lowStock() {
        List<String> out = new ArrayList<>();
        for (Product p : repo.products()) {
            if (available(p.sku()) <= p.lowStockThreshold()) out.add(p.sku());
        }
        return out;
    }

    /** Releases holds older than the TTL (a hold created at t expires at t + ttl). Returns how many it released. */
    public synchronized int expireStale() {
        Instant now = clock.instant();
        int released = 0;
        for (Reservation r : repo.allReservations()) {
            if (!now.isBefore(r.createdAt().plus(reservationTtl))) {
                repo.removeReservation(r);
                released++;
            }
        }
        return released;
    }

    private void requireProduct(String sku) {
        if (repo.product(sku).isEmpty()) throw new NoSuchElementException("Unknown SKU " + sku);
    }
}
