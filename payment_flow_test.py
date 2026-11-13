#!/usr/bin/env python3
"""
Comprehensive test for Feature 1: Driver details after payment
This test will actually complete a payment flow to properly test the assigned_driver field
"""

import requests
import json

# Backend URL from environment  
BACKEND_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com/api"

class MoverPaymentTester:
    def __init__(self):
        self.user_token = None
        self.driver_token = None
        
    def post(self, endpoint: str, data: dict, token: str = None) -> requests.Response:
        """Make POST request with optional auth"""
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return requests.post(f"{BACKEND_URL}{endpoint}", json=data, headers=headers)
    
    def get(self, endpoint: str, token: str = None) -> requests.Response:
        """Make GET request with optional auth"""
        headers = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return requests.get(f"{BACKEND_URL}{endpoint}", headers=headers)
    
    def login_users(self):
        """Login both test users and save tokens"""
        # Login user
        user_response = self.post("/auth/login", {
            "email": "sarah@test.com",
            "password": "Test1234!"
        })
        
        if user_response.status_code == 200:
            self.user_token = user_response.json()["token"]
            print("✅ User login successful")
        else:
            print(f"❌ User login failed: {user_response.status_code}")
            return False
        
        # Login driver
        driver_response = self.post("/auth/login", {
            "email": "james@test.com", 
            "password": "Test1234!"
        })
        
        if driver_response.status_code == 200:
            self.driver_token = driver_response.json()["token"]
            print("✅ Driver login successful")
        else:
            print(f"❌ Driver login failed: {driver_response.status_code}")
            return False
            
        return True
    
    def test_payment_and_driver_details(self):
        """Test the full payment flow and driver details"""
        print("\n=== TESTING PAYMENT FLOW AND DRIVER DETAILS ===")
        
        # Find a job with driver_assigned status
        jobs_response = self.get("/jobs", self.user_token)
        
        if jobs_response.status_code != 200:
            print(f"❌ Failed to get jobs: {jobs_response.status_code}")
            return
        
        jobs = jobs_response.json()
        driver_assigned_job = None
        
        for job in jobs:
            if job.get("status") == "driver_assigned" and job.get("accepted_quote_id"):
                driver_assigned_job = job
                break
        
        if not driver_assigned_job:
            print("❌ No jobs found with driver_assigned status")
            return
        
        job_id = driver_assigned_job["id"]
        print(f"✅ Found driver assigned job: {job_id}")
        
        # Initialize payment
        print("💳 Initializing payment...")
        payment_init_response = self.post(f"/payment/initialize?job_id={job_id}", {}, self.user_token)
        
        if payment_init_response.status_code != 200:
            print(f"❌ Payment initialization failed: {payment_init_response.status_code}")
            print(f"Response: {payment_init_response.text}")
            return
        
        payment_data = payment_init_response.json()
        reference = payment_data.get("reference")
        print(f"✅ Payment initialized with reference: {reference}")
        
        # Simulate payment verification (normally Paystack would call this)
        print("🔍 Verifying payment...")
        # Note: In a real scenario, this would be called by Paystack after payment
        # For testing, we'll call it directly to simulate successful payment
        verify_response = self.get(f"/payment/verify/{reference}", self.user_token)
        
        if verify_response.status_code != 200:
            print(f"❌ Payment verification failed: {verify_response.status_code}")
            print(f"Response: {verify_response.text}")
            # This might fail because it's trying to verify with Paystack
            # Let's check if we can manually update the job status
            print("ℹ️ Payment verification with Paystack may fail in test environment")
            
            # Let's check the job details after attempted payment
            job_details_response = self.get(f"/jobs/{job_id}", self.user_token)
            if job_details_response.status_code == 200:
                job_details = job_details_response.json()
                print(f"Job status after payment attempt: {job_details.get('status')}")
                print(f"Payment status: {job_details.get('payment_status')}")
                
                if "assigned_driver" in job_details:
                    print("✅ assigned_driver field is present")
                    assigned_driver = job_details["assigned_driver"]
                    required_fields = ["full_name", "profile_photo", "phone", "license_plate", "vehicle_photo", "vehicle_type"]
                    present_fields = [field for field in required_fields if field in assigned_driver]
                    missing_fields = [field for field in required_fields if field not in assigned_driver or assigned_driver[field] is None]
                    
                    print(f"Present fields: {present_fields}")
                    print(f"Missing fields: {missing_fields}")
                else:
                    print("❌ assigned_driver field not present (expected since payment not completed)")
            
            return
        
        print("✅ Payment verified successfully")
        
        # Now check job details for assigned_driver field
        print("🔍 Checking job details for assigned_driver field...")
        job_details_response = self.get(f"/jobs/{job_id}", self.user_token)
        
        if job_details_response.status_code != 200:
            print(f"❌ Failed to get job details: {job_details_response.status_code}")
            return
        
        job_details = job_details_response.json()
        
        if "assigned_driver" in job_details:
            print("✅ assigned_driver field is present")
            assigned_driver = job_details["assigned_driver"]
            required_fields = ["full_name", "profile_photo", "phone", "license_plate", "vehicle_photo", "vehicle_type"]
            
            print(f"Assigned driver data: {json.dumps(assigned_driver, indent=2)}")
            
            present_fields = [field for field in required_fields if field in assigned_driver and assigned_driver[field] is not None]
            missing_fields = [field for field in required_fields if field not in assigned_driver or assigned_driver[field] is None]
            
            print(f"✅ Present fields ({len(present_fields)}): {present_fields}")
            if missing_fields:
                print(f"❌ Missing fields ({len(missing_fields)}): {missing_fields}")
            else:
                print("✅ All required fields present!")
                
            # Also check quotes for driver details
            quotes = job_details.get("quotes", [])
            for quote in quotes:
                if quote.get("status") == "accepted":
                    quote_driver = quote.get("driver", {})
                    if "phone" in quote_driver and "license_plate" in quote_driver:
                        print("✅ Quote also contains driver phone and license_plate")
                    else:
                        print(f"❌ Quote missing driver details: {list(quote_driver.keys())}")
        else:
            print("❌ assigned_driver field not present")
            print(f"Job status: {job_details.get('status')}")
            print(f"Payment status: {job_details.get('payment_status')}")

if __name__ == "__main__":
    tester = MoverPaymentTester()
    if tester.login_users():
        tester.test_payment_and_driver_details()