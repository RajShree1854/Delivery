import { useState } from "react"
import { Heart, ShoppingBag, ThumbsDown, Trash2 } from "lucide-react"
import {
  cartLimit,
  money,
  paise,
  type Cart,
  type CartRequest,
  type CartResponse,
  type MealOption,
  type Status,
} from "../shared/model.js"
import { protein, type Occasion } from "../shared/planner.js"
import { api, message } from "./api.js"
import { ErrorText, Modal, Photo, Veg } from "./ui.js"

interface DetailProps {
  item: MealOption
  occasion: Occasion
  remaining: number
  buffer: number
  status: Status
  favorite: boolean
  close: () => void
  rate: (value: 1 | -1 | 0) => Promise<void>
  record: (amount: number, orderId?: string, count?: boolean) => Promise<void>
  skip: () => Promise<void>
}

function Cost({ label, value }: { label: string; value: number }) {
  return (
    <div className="between">
      <span>{label}</span>
      <b>{money(value)}</b>
    </div>
  )
}

export function Details({
  item,
  occasion,
  remaining,
  buffer,
  status,
  favorite,
  close,
  rate,
  record,
  skip,
}: DetailProps) {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [cart, setCart] = useState<Cart>()
  const [coupons, setCoupons] = useState<string[]>()
  const [clear, setClear] = useState(false)
  const [actual, setActual] = useState(String((item.price + buffer) / 100))
  const [confirmed, setConfirmed] = useState(false)
  const [countBudget, setCountBudget] = useState(true)
  const [placed, setPlaced] = useState<string>()
  const [notice, setNotice] = useState("")
  const total = paise(actual)
  const address = status.address
  const live = status.mode === "LIVE"

  async function perform(action: () => Promise<void>) {
    if (busy || placed) return
    setBusy(true)
    setError("")
    setNotice("")
    try {
      await action()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  async function update(request: CartRequest) {
    if (!address) return
    await perform(async () => {
      setConfirmed(false)
      setClear(false)
      const result = await api<CartResponse>("swiggy/cart", { addressId: address.id, request })
      if (result.orderId && result.total) {
        setPlaced(result.orderId)
        await record(result.total, result.orderId, countBudget)
        return
      }
      setCoupons(result.coupons)
      if (result.coupons) return
      setCart(result.cart)
      if (!result.cart) setNotice("Your Swiggy cart is empty.")
    })
  }
  const mismatch =
    cart?.items.length !== 1 ||
    cart.items[0]?.name !== item.name ||
    cart.restaurant !== item.restaurant
  const limit = cart && (cart.total > remaining || cart.total > cartLimit)
  return (
    <Modal title={cart ? "Review Swiggy cart" : "Meal details"} busy={busy} close={close}>
      <div className="stack details">
        {placed ? (
          <p className="notice">
            Swiggy order {placed} was placed. Check the Swiggy app for updates.
          </p>
        ) : cart ? (
          <>
            <p>{cart.restaurant} · Cash on delivery</p>
            {cart.items.map((i, n) => (
              <div key={n}>
                <strong>
                  {i.quantity} × {i.name}
                </strong>
                <small>{i.details.join(", ")}</small>
              </div>
            ))}
            <div className="cost">
              <Cost label="Items" value={cart.subtotal} />
              <Cost label="Delivery" value={cart.delivery} />
              <Cost label="Taxes and charges" value={cart.taxes} />
              {!!cart.discount && <Cost label="Coupon" value={-cart.discount} />}
              <Cost label="Total due" value={cart.total} />
            </div>
            <p>
              <strong>Deliver now to </strong>
              {address?.addressLine}
            </p>
            <div className="row wrap">
              <button disabled={busy} onClick={() => update({ action: "get" })}>
                Refresh cart
              </button>
              {!mismatch && (
                <button disabled={busy} onClick={() => update({ action: "coupons" })}>
                  Find coupons
                </button>
              )}
              <button disabled={busy} className="plain danger" onClick={() => setClear(!clear)}>
                <Trash2 size={16} />
                Clear cart
              </button>
            </div>
            {clear && (
              <button
                className="danger"
                disabled={busy}
                onClick={() => update({ action: "clear", confirmed: true })}
              >
                Confirm clearing all items from Swiggy
              </button>
            )}
            {coupons && (
              <div className="row wrap">
                {coupons.length
                  ? coupons.map((code) => (
                      <button
                        key={code}
                        disabled={busy}
                        onClick={() => update({ action: "apply", code })}
                      >
                        Apply {code}
                      </button>
                    ))
                  : "No applicable coupons."}
              </div>
            )}
            <ErrorText
              text={
                cart.blocked ??
                (mismatch
                  ? "This cart contains a different meal. Review it in Swiggy."
                  : limit
                    ? "This exceeds your remaining budget."
                    : undefined)
              }
            />
            {!mismatch && !limit && !cart.blocked && cart.quote && (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={countBudget}
                    onChange={(e) => setCountBudget(e.target.checked)}
                  />
                  Count this order toward my mess budget
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  I confirm this real order for immediate delivery and will pay {money(cart.total)}{" "}
                  in cash.
                </label>
                <button
                  className="primary"
                  disabled={busy || !confirmed}
                  onClick={() =>
                    update({
                      action: "order",
                      confirmed: true,
                      total: cart.total,
                      slot: occasion.slot,
                      quote: cart.quote!,
                    })
                  }
                >
                  Place real order · {money(cart.total)}
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <Photo item={item} />
            <div>
              <div className="between">
                <h3>
                  <Veg item={item} />
                  {item.name}
                </h3>
                <div className="row">
                  <button
                    className="icon"
                    aria-label="Like meal"
                    aria-pressed={favorite}
                    disabled={busy}
                    onClick={() => perform(() => rate(favorite ? 0 : 1))}
                  >
                    <Heart fill={favorite ? "currentColor" : "none"} />
                  </button>
                  <button
                    className="icon"
                    aria-label="Dislike meal"
                    disabled={busy}
                    onClick={() => perform(() => rate(-1))}
                  >
                    <ThumbsDown />
                  </button>
                </div>
              </div>
              <p>
                {item.restaurant}
                {item.distance !== undefined ? " · " + item.distance + " km" : ""} ·{" "}
                {live ? "Live Swiggy MCP · In stock" : "Simulated · Available"}
              </p>
            </div>
            {protein(item.name) && (
              <small>
                Protein suggestion based on ingredients. Nutrition hasn’t been verified.
              </small>
            )}
            <div className="cost">
              <Cost label="Item price" value={item.price} />
              <Cost label="Fee and tax buffer" value={buffer} />
              <Cost label="Estimated total" value={item.price + buffer} />
            </div>
            {live ? (
              <>
                <small>
                  Add one item for immediate delivery. Existing cart items are preserved. The
                  Builders Club limit is ₹1,000.
                </small>
                <button
                  disabled={busy || item.price + buffer > cartLimit}
                  className="primary"
                  onClick={() => update({ action: "add", id: item.id })}
                >
                  <ShoppingBag size={18} />
                  Add to Swiggy cart
                </button>
                <button disabled={busy} onClick={() => update({ action: "get" })}>
                  View Swiggy cart
                </button>
              </>
            ) : (
              <>
                <label>
                  Final simulated total (₹)
                  <input
                    inputMode="decimal"
                    value={actual}
                    onChange={(e) => {
                      setActual(e.target.value)
                      setConfirmed(false)
                    }}
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={countBudget}
                    onChange={(e) => setCountBudget(e.target.checked)}
                  />
                  Count this order toward my mess budget
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  I confirm the total including fees. No real order will be placed.
                </label>
                <button
                  className="primary"
                  disabled={busy || !confirmed}
                  onClick={() =>
                    perform(async () => {
                      if (!(total > 0 && total <= remaining))
                        throw new Error("Enter a positive total within " + money(remaining) + ".")
                      await record(total, undefined, countBudget)
                    })
                  }
                >
                  Simulate purchase
                </button>
              </>
            )}
            <button disabled={busy} className="plain" onClick={() => perform(skip)}>
              Skip and eat at the mess
            </button>
          </>
        )}
        {busy && <small role="status">Working…</small>}
        {notice && <p role="status">{notice}</p>}
        <ErrorText text={error} />
      </div>
    </Modal>
  )
}
