package inventory.repo;

import inventory.model.Product;
import inventory.model.Reservation;

import java.util.List;
import java.util.Optional;

/** Storage for products, on-hand stock and reservations. Not thread-safe on its own: the service locks around it. */
public interface InventoryRepository {
    void saveProduct(Product product);

    Optional<Product> product(String sku);

    /** All products, sorted by SKU. */
    List<Product> products();

    int onHand(String sku);

    void setOnHand(String sku, int qty);

    void addReservation(Reservation reservation);

    void removeReservation(Reservation reservation);

    /** Reservations of one order, oldest first. */
    List<Reservation> reservationsForOrder(String orderId);

    /** Every open reservation, oldest first. */
    List<Reservation> allReservations();

    /** Total units currently reserved for a SKU. */
    int reservedQty(String sku);
}
