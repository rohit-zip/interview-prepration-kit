package inventory.repo;

import inventory.model.Product;
import inventory.model.Reservation;
import inventory.support.Metrics;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

public final class InMemoryInventoryRepository implements InventoryRepository {
    private final Map<String, Product> products = new TreeMap<>();
    private final Map<String, Integer> onHand = new HashMap<>();
    private final Map<Long, Reservation> reservations = new LinkedHashMap<>();
    private final Map<String, List<Reservation>> byOrder = new HashMap<>();
    private final Map<String, Integer> reservedBySku = new HashMap<>();
    private final Metrics metrics;

    public InMemoryInventoryRepository(Metrics metrics) {
        this.metrics = metrics;
    }

    @Override
    public void saveProduct(Product product) {
        products.put(product.sku(), product);
    }

    @Override
    public Optional<Product> product(String sku) {
        return Optional.ofNullable(products.get(sku));
    }

    @Override
    public List<Product> products() {
        return List.copyOf(products.values());
    }

    @Override
    public int onHand(String sku) {
        return onHand.getOrDefault(sku, 0);
    }

    @Override
    public void setOnHand(String sku, int qty) {
        onHand.put(sku, qty);
    }

    @Override
    public void addReservation(Reservation r) {
        reservations.put(r.id(), r);
        byOrder.computeIfAbsent(r.orderId(), k -> new ArrayList<>()).add(r);
        reservedBySku.merge(r.sku(), r.qty(), Integer::sum);
    }

    @Override
    public void removeReservation(Reservation r) {
        if (reservations.remove(r.id()) == null) return;
        List<Reservation> list = byOrder.get(r.orderId());
        list.remove(r);
        if (list.isEmpty()) byOrder.remove(r.orderId());
        reservedBySku.merge(r.sku(), -r.qty(), Integer::sum);
    }

    @Override
    public List<Reservation> reservationsForOrder(String orderId) {
        return List.copyOf(byOrder.getOrDefault(orderId, List.of()));
    }

    @Override
    public List<Reservation> allReservations() {
        return List.copyOf(reservations.values());
    }

    @Override
    public int reservedQty(String sku) {
        // O(1): a running total per SKU, kept in step by addReservation and removeReservation.
        metrics.recordRead();
        return reservedBySku.getOrDefault(sku, 0);
    }
}
